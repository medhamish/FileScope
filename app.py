import heapq
from flask import Flask, render_template, jsonify, request
from pathlib import Path
import os
import shutil
import string
import mimetypes
import stat
import platform
import getpass
import socket
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from urllib.parse import urlencode
from datetime import datetime

try:
    import psutil
except ImportError:
    psutil = None

app = Flask(__name__)
largest_scan_executor = ThreadPoolExecutor(max_workers=2)
largest_scan_jobs = {}
largest_scan_jobs_lock = Lock()
DEMO_MODE = os.environ.get("VERCEL") == "1"
DEMO_ROOT = os.path.join(app.root_path, "demo_storage")

FILE_CATEGORIES = {
    "documents": {".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt", ".md", ".xls", ".xlsx", ".csv", ".ods", ".ppt", ".pptx", ".odp"},
    "images": {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".svg", ".tif", ".tiff", ".ico", ".heic", ".raw"},
    "videos": {".mp4", ".mov", ".avi", ".mkv", ".webm", ".wmv", ".m4v", ".mpeg", ".mpg"},
    "audio": {".mp3", ".wav", ".flac", ".aac", ".ogg", ".m4a", ".wma"},
    "archives": {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz"},
    "code": {".py", ".js", ".html", ".htm", ".css", ".java", ".c", ".cpp", ".h", ".hpp", ".cs", ".php", ".rb", ".go", ".rs", ".ts", ".jsx", ".tsx", ".json", ".xml", ".sql", ".sh", ".bat", ".ps1", ".yaml", ".yml", ".toml", ".ipynb"},
}


def file_category(extension):
    return next((name for name, extensions in FILE_CATEGORIES.items() if extension in extensions), "others")


@app.route("/")
def home():
    return render_template("index.html", demo_mode=DEMO_MODE)


# Get available disk drives
@app.route("/api/drives")
def get_drives():
    if DEMO_MODE:
        total = 256 * 1024 ** 3
        used = 112 * 1024 ** 3
        return jsonify([{"name": DEMO_ROOT, "label": "Demo Drive", "total": total, "used": used, "free": total - used}])

    drives = []

    for letter in string.ascii_uppercase:
        drive = f"{letter}:\\"

        if os.path.exists(drive):
            try:
                usage = shutil.disk_usage(drive)

                drives.append({
                    "name": drive,
                    "total": usage.total,
                    "used": usage.used,
                    "free": usage.free
                })
            except OSError:
                continue

    return jsonify(drives)


@app.route("/api/system-info")
def get_system_info():
    memory = None
    cpu_usage = None
    uptime_seconds = None
    physical_cores = None

    if psutil is not None:
        try:
            cpu_usage = psutil.cpu_percent(interval=0.15)
            memory_stats = psutil.virtual_memory()
            memory = {
                "total": memory_stats.total,
                "used": memory_stats.used,
                "available": memory_stats.available,
                "percent": memory_stats.percent
            }
            uptime_seconds = max(0, int(time.time() - psutil.boot_time()))
            physical_cores = psutil.cpu_count(logical=False)
        except (OSError, RuntimeError):
            pass

    if memory is None and platform.system() == "Linux":
        try:
            memory_values = {}
            with open("/proc/meminfo", encoding="utf-8") as meminfo:
                for line in meminfo:
                    key, value = line.split(":", 1)
                    memory_values[key] = int(value.strip().split()[0]) * 1024
            total = memory_values["MemTotal"]
            available = memory_values.get("MemAvailable", 0)
            used = total - available
            memory = {"total": total, "used": used, "available": available,
                      "percent": round(used * 100 / total, 1) if total else 0}
            with open("/proc/uptime", encoding="utf-8") as uptime_file:
                uptime_seconds = int(float(uptime_file.read().split()[0]))
        except (OSError, KeyError, ValueError):
            pass

    drive_response = get_drives()
    drive_data = drive_response.get_json()
    return jsonify({
        "operating_system": {
            "name": platform.system(),
            "version": platform.version(),
            "release": platform.release(),
            "architecture": platform.architecture()[0]
        },
        "hostname": socket.gethostname(),
        "username": getpass.getuser(),
        "processor": platform.processor() or platform.uname().processor or platform.machine(),
        "cpu_cores": {"physical": physical_cores, "logical": os.cpu_count()},
        "cpu_usage_percent": cpu_usage,
        "memory": memory,
        "drives": drive_data,
        "uptime_seconds": uptime_seconds,
        "sampled_at": datetime.now().strftime("%d-%m-%Y %H:%M:%S"),
        "telemetry_available": psutil is not None
    })


# Browse files and folders
@app.route("/api/browse")
def browse_directory():
    directory = request.args.get("path")

    if not directory or not os.path.isdir(directory):
        return jsonify({"error": "Invalid directory"}), 400

    items = []

    try:
        for entry in os.scandir(directory):
            try:
                stat = entry.stat(follow_symlinks=False)
                is_folder = entry.is_dir(follow_symlinks=False)

                items.append({
                    "name": entry.name,
                    "type": "Folder" if is_folder else "File",
                    "size": stat.st_size,
                    "modified": datetime.fromtimestamp(
                        stat.st_mtime
                    ).strftime("%d-%m-%Y %H:%M"),
                    "extension": (
                        Path(entry.name).suffix.lower()
                        if not is_folder else ""
                    ),
                    "path": entry.path
                })

            except OSError:
                continue

        items.sort(key=lambda x: (
            x["type"] != "Folder",
            x["name"].lower()
        ))

        return jsonify(items)

    except PermissionError:
        return jsonify({"error": "Access denied"}), 403


@app.route("/api/largest-files")
def largest_files():
    scan_path = request.args.get("path", "")
    try:
        limit = int(request.args.get("limit", "10"))
    except ValueError:
        return jsonify({"error": "Limit must be 10, 20, or 50"}), 400
    if limit not in (10, 20, 50):
        return jsonify({"error": "Limit must be 10, 20, or 50"}), 400
    category = request.args.get("category", "all").lower()
    valid_categories = {"all", "documents", "images", "videos", "audio", "archives", "applications", "other"}
    if category not in valid_categories:
        return jsonify({"error": "Invalid file category"}), 400
    if not scan_path or not os.path.isdir(scan_path):
        return jsonify({"error": "Select an existing drive or folder"}), 400

    absolute_path = os.path.abspath(scan_path)
    roots = [f"{letter}:\\" for letter in string.ascii_uppercase if os.path.isdir(f"{letter}:\\")]
    path_is_on_drive = False
    for root in roots:
        try:
            if os.path.commonpath([absolute_path, os.path.abspath(root)]).casefold() == os.path.abspath(root).casefold():
                path_is_on_drive = True
                break
        except ValueError:
            continue
    is_demo_path = DEMO_MODE and os.path.commonpath([absolute_path, os.path.abspath(DEMO_ROOT)]) == os.path.abspath(DEMO_ROOT)
    if not path_is_on_drive and not is_demo_path:
        return jsonify({"error": "Scan path must be on an available drive"}), 400

    extension_categories = {
        "documents": {".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt", ".md", ".xls", ".xlsx", ".csv", ".ods", ".ppt", ".pptx", ".odp"},
        "images": {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".svg", ".tif", ".tiff", ".ico", ".heic", ".raw"},
        "videos": {".mp4", ".mov", ".avi", ".mkv", ".webm", ".wmv", ".m4v", ".mpeg", ".mpg"},
        "audio": {".mp3", ".wav", ".flac", ".aac", ".ogg", ".m4a", ".wma"},
        "archives": {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz"},
        "applications": {".exe", ".msi", ".apk", ".appx", ".dll"}
    }

    def category_for(extension):
        return next((name for name, extensions in extension_categories.items() if extension in extensions), "other")

    total_files = 0
    total_size = 0
    largest = None
    matches = []
    scan_errors = 0

    def record_walk_error(_error):
        nonlocal scan_errors
        scan_errors += 1

    for root, dirs, files in os.walk(absolute_path, topdown=True, onerror=record_walk_error, followlinks=False):
        dirs[:] = [name for name in dirs if not os.path.islink(os.path.join(root, name))]
        for name in files:
            filepath = os.path.join(root, name)
            try:
                if os.path.islink(filepath):
                    continue
                stat = os.stat(filepath, follow_symlinks=False)
                extension = Path(name).suffix.lower()
                total_files += 1
                total_size += stat.st_size
                if largest is None or stat.st_size > largest["size"]:
                    largest = {"name": name, "path": filepath, "size": stat.st_size}
                if category != "all" and category_for(extension) != category:
                    continue
                mime_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
                file_data = {
                    "name": name,
                    "type": mime_type,
                    "extension": extension or "No extension",
                    "size": stat.st_size,
                    "path": filepath,
                    "modified": datetime.fromtimestamp(stat.st_mtime).strftime("%d-%m-%Y %H:%M"),
                    "category": category_for(extension)
                }
                heap_entry = (stat.st_size, filepath.casefold(), file_data)
                if len(matches) < limit:
                    heapq.heappush(matches, heap_entry)
                elif heap_entry[:2] > matches[0][:2]:
                    heapq.heapreplace(matches, heap_entry)
            except (PermissionError, OSError):
                scan_errors += 1

    result_files = [entry[2] for entry in sorted(matches, key=lambda entry: (-entry[0], entry[1]))]
    return jsonify({
        "path": absolute_path,
        "total_files": total_files,
        "total_size": total_size,
        "largest_file": largest,
        "average_size": total_size / total_files if total_files else 0,
        "scan_errors": scan_errors,
        "files": result_files
    })


def run_largest_scan(query_string):
    # Reuse the validated scanner in its own Flask request context.
    with app.test_request_context(f"/api/largest-files?{query_string}"):
        result = largest_files()
        response, status_code = result if isinstance(result, tuple) else (result, result.status_code)
        payload = response.get_json()
        if status_code >= 400:
            raise RuntimeError(payload.get("error", "Scan failed"))
        return payload


@app.route("/api/largest-files/start", methods=["POST"])
def start_largest_file_scan():
    args = request.get_json(silent=True) or {}
    query_string = urlencode({
        "path": args.get("path", ""),
        "limit": args.get("limit", 10),
        "category": args.get("category", "all")
    })
    job_id = uuid.uuid4().hex
    future = largest_scan_executor.submit(run_largest_scan, query_string)
    with largest_scan_jobs_lock:
        largest_scan_jobs[job_id] = future
        completed_jobs = [key for key, task in largest_scan_jobs.items() if task.done()]
        for key in completed_jobs[:-20]:
            del largest_scan_jobs[key]
    return jsonify({"job_id": job_id}), 202


@app.route("/api/largest-files/status/<job_id>")
def largest_file_scan_status(job_id):
    with largest_scan_jobs_lock:
        future = largest_scan_jobs.get(job_id)
    if future is None:
        return jsonify({"error": "Scan not found. Start it again."}), 404
    if not future.done():
        return jsonify({"done": False})
    try:
        return jsonify({"done": True, "result": future.result()})
    except Exception as error:
        return jsonify({"done": True, "error": str(error)}), 500


def run_file_insights_scan(query_string):
    with app.test_request_context(f"/api/analytics?{query_string}"):
        result = analyze_directory()
        response, status_code = result if isinstance(result, tuple) else (result, result.status_code)
        payload = response.get_json()
        if status_code >= 400:
            raise RuntimeError(payload.get("error", "Scan failed"))
        return payload


def run_permissions_scan(query_string):
    with app.test_request_context(f"/api/permissions?{query_string}"):
        result = scan_permissions()
        response, status_code = result if isinstance(result, tuple) else (result, result.status_code)
        payload = response.get_json()
        if status_code >= 400:
            raise RuntimeError(payload.get("error", "Scan failed"))
        return payload


@app.route("/api/file-insights/start", methods=["POST"])
def start_file_insights_scan():
    args = request.get_json(silent=True) or {}
    query_string = urlencode({"path": args.get("path", "")})
    job_id = uuid.uuid4().hex
    future = largest_scan_executor.submit(run_file_insights_scan, query_string)
    with largest_scan_jobs_lock:
        largest_scan_jobs[job_id] = future
        completed_jobs = [key for key, task in largest_scan_jobs.items() if task.done()]
        for key in completed_jobs[:-20]:
            del largest_scan_jobs[key]
    return jsonify({"job_id": job_id}), 202


@app.route("/api/file-insights/status/<job_id>")
def file_insights_scan_status(job_id):
    with largest_scan_jobs_lock:
        future = largest_scan_jobs.get(job_id)
    if future is None:
        return jsonify({"error": "Scan not found. Start it again."}), 404
    if not future.done():
        return jsonify({"done": False})
    try:
        return jsonify({"done": True, "result": future.result()})
    except Exception as error:
        return jsonify({"done": True, "error": str(error)}), 500


@app.route("/api/permissions/start", methods=["POST"])
def start_permissions_scan():
    args = request.get_json(silent=True) or {}
    query_string = urlencode({"path": args.get("path", "")})
    job_id = uuid.uuid4().hex
    future = largest_scan_executor.submit(run_permissions_scan, query_string)
    with largest_scan_jobs_lock:
        largest_scan_jobs[job_id] = future
    return jsonify({"job_id": job_id}), 202


@app.route("/api/permissions/status/<job_id>")
def permissions_scan_status(job_id):
    with largest_scan_jobs_lock:
        future = largest_scan_jobs.get(job_id)
    if future is None:
        return jsonify({"error": "Scan not found. Start it again."}), 404
    if not future.done():
        return jsonify({"done": False})
    try:
        return jsonify({"done": True, "result": future.result()})
    except Exception as error:
        return jsonify({"done": True, "error": str(error)}), 500


# Storage Analytics API
@app.route("/api/permissions")
def scan_permissions():
    directory = request.args.get("path", "")
    if not directory or not os.path.isdir(directory):
        return jsonify({"error": "Select an existing drive or folder"}), 400

    scan_path = os.path.realpath(directory)
    drive_roots = [f"{letter}:\\" for letter in string.ascii_uppercase if os.path.isdir(f"{letter}:\\")]
    allowed = False
    for drive_root in drive_roots:
        try:
            if os.path.commonpath([scan_path, os.path.abspath(drive_root)]).casefold() == os.path.abspath(drive_root).casefold():
                allowed = True
                break
        except ValueError:
            continue
    is_demo_path = DEMO_MODE and os.path.commonpath([scan_path, os.path.realpath(DEMO_ROOT)]) == os.path.realpath(DEMO_ROOT)
    if not allowed and not is_demo_path:
        return jsonify({"error": "Scan path must be on an available drive"}), 400

    executable_extensions = {".exe", ".com", ".bat", ".cmd", ".msi", ".scr", ".ps1", ".vbs", ".js", ".py", ".sh"}
    totals = {"files": 0, "folders": 0, "read_only": 0, "hidden": 0, "executable": 0}
    entries = []
    scan_errors = 0
    max_entries = 5000

    def record_walk_error(_error):
        nonlocal scan_errors
        scan_errors += 1

    def describe_entry(path, name, is_directory):
        nonlocal scan_errors
        try:
            result = os.stat(path, follow_symlinks=False)
            attributes = getattr(result, "st_file_attributes", 0)
            readonly_flag = getattr(stat, "FILE_ATTRIBUTE_READONLY", 0x01)
            hidden_flag = getattr(stat, "FILE_ATTRIBUTE_HIDDEN", 0x02)
            system_flag = getattr(stat, "FILE_ATTRIBUTE_SYSTEM", 0x04)
            archive_flag = getattr(stat, "FILE_ATTRIBUTE_ARCHIVE", 0x20)
            readonly = bool(attributes & readonly_flag) if os.name == "nt" else not bool(result.st_mode & (stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH))
            hidden = name.startswith(".") or bool(attributes & hidden_flag)
            system = bool(attributes & system_flag) if os.name == "nt" else None
            archive = bool(attributes & archive_flag) if os.name == "nt" else None
            extension = Path(name).suffix.lower()
            executable = extension in executable_extensions or (os.name != "nt" and os.access(path, os.X_OK) and not is_directory)
            access = {
                "read": os.access(path, os.R_OK),
                "write": os.access(path, os.W_OK),
                "execute": os.access(path, os.X_OK)
            }
            created_timestamp = getattr(result, "st_birthtime", None)
            if created_timestamp is None and os.name == "nt":
                created_timestamp = result.st_ctime
            permissions = stat.filemode(result.st_mode)
            entry = {
                "name": name,
                "path": path,
                "type": "Folder" if is_directory else (mimetypes.guess_type(name)[0] or "File"),
                "is_folder": is_directory,
                "size": result.st_size,
                "extension": extension or "—",
                "permissions": permissions,
                "access": access,
                "read_only": readonly,
                "hidden": hidden,
                "system": system,
                "archive": archive,
                "executable": executable,
                "created": datetime.fromtimestamp(created_timestamp).strftime("%d-%m-%Y %H:%M") if created_timestamp is not None else None,
                "modified": datetime.fromtimestamp(result.st_mtime).strftime("%d-%m-%Y %H:%M")
            }
            if is_directory:
                totals["folders"] += 1
            else:
                totals["files"] += 1
                totals["read_only"] += int(readonly)
                totals["hidden"] += int(hidden)
                totals["executable"] += int(executable)
            if len(entries) < max_entries:
                entries.append(entry)
        except (PermissionError, OSError):
            scan_errors += 1

    root_name = os.path.basename(os.path.normpath(scan_path)) or scan_path
    describe_entry(scan_path, root_name, True)
    for root, dirs, files in os.walk(scan_path, topdown=True, onerror=record_walk_error, followlinks=False):
        dirs[:] = [name for name in dirs if not os.path.islink(os.path.join(root, name))]
        for dirname in dirs:
            describe_entry(os.path.join(root, dirname), dirname, True)
        for filename in files:
            path = os.path.join(root, filename)
            if os.path.islink(path):
                continue
            describe_entry(path, filename, False)

    return jsonify({
        "path": scan_path,
        "totals": totals,
        "entries": entries,
        "entries_returned": len(entries),
        "scan_errors": scan_errors
    })


@app.route("/api/analytics")
def analyze_directory():

    directory = request.args.get("path")

    if not directory or not os.path.isdir(directory):
        return jsonify({"error": "Invalid directory"}), 400

    total_files = 0
    total_folders = 0
    total_size = 0

    extensions = {}
    category_totals = {
        name: {"count": 0, "size": 0}
        for name in (*FILE_CATEGORIES.keys(), "others")
    }
    folder_sizes = {}
    largest_files = []
    scan_errors = 0

    def record_analytics_walk_error(_error):
        nonlocal scan_errors
        scan_errors += 1

    try:
        for root, dirs, files in os.walk(
            directory,
            topdown=True,
            onerror=record_analytics_walk_error,
            followlinks=False
        ):

            # Avoid following symbolic-link directories
            dirs[:] = [
                d for d in dirs
                if not os.path.islink(os.path.join(root, d))
            ]

            total_folders += len(dirs)

            for filename in files:

                filepath = os.path.join(root, filename)

                try:
                    if os.path.islink(filepath):
                        continue

                    size = os.path.getsize(filepath)

                    total_files += 1
                    total_size += size

                    # File extension statistics
                    extension = (
                        Path(filename).suffix.lower()
                        or "No extension"
                    )

                    if extension not in extensions:
                        extensions[extension] = {
                            "count": 0,
                            "size": 0
                        }

                    extensions[extension]["count"] += 1
                    extensions[extension]["size"] += size

                    category = file_category(extension)
                    category_totals[category]["count"] += 1
                    category_totals[category]["size"] += size

                    # Calculate immediate folder sizes
                    relative_path = os.path.relpath(
                        root, directory
                    )

                    parts = Path(relative_path).parts

                    folder_name = (
                        parts[0] if parts
                        else "Files in selected folder"
                    )

                    folder_sizes[folder_name] = (
                        folder_sizes.get(folder_name, 0) + size
                    )

                    # Keep the 10 largest files
                    file_data = {
                        "name": filename,
                        "path": filepath,
                        "size": size
                    }

                    entry = (size, filepath, file_data)

                    if len(largest_files) < 10:
                        heapq.heappush(largest_files, entry)

                    elif size > largest_files[0][0]:
                        heapq.heapreplace(largest_files, entry)

                except (PermissionError, OSError):
                    scan_errors += 1
                    continue

        extension_data = [
            {
                "extension": ext,
                "count": data["count"],
                "size": data["size"],
                "category": file_category(ext)
            }
            for ext, data in extensions.items()
        ]

        extension_data.sort(
            key=lambda x: x["size"],
            reverse=True
        )

        folder_data = [
            {
                "name": name,
                "size": size
            }
            for name, size in folder_sizes.items()
        ]

        folder_data.sort(
            key=lambda x: x["size"],
            reverse=True
        )

        largest_data = [
            item[2]
            for item in sorted(
                largest_files,
                reverse=True
            )
        ]

        return jsonify({
            "path": directory,
            "total_files": total_files,
            "total_folders": total_folders,
            "total_size": total_size,
            "scan_errors": scan_errors,
            "extensions": extension_data,
            "categories": [
                {"category": name, **data}
                for name, data in category_totals.items()
            ],
            "folders": folder_data,
            "largest_files": largest_data
        })

    except OSError:
        return jsonify({
            "error": "Unable to analyze directory"
        }), 500


if __name__ == "__main__":
    app.run(debug=True)
