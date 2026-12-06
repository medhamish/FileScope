
let drives = [];
let currentPath = "";
let currentItems = [];
let storageChart = null;
let largestFilesChart = null;
let largestScanRequest = 0;
let insightsData = null;
let insightsDoughnutChart = null;
let insightsStorageChart = null;
let insightsScanRequest = 0;
let permissionsData = null;
let permissionsScanRequest = 0;

// Convert bytes into readable storage units
function formatBytes(bytes) {
    if (bytes === 0) return "0 Bytes";

    const units = ["Bytes", "KB", "MB", "GB", "TB"];
    const index = Math.floor(Math.log(bytes) / Math.log(1024));

    return (
        (bytes / Math.pow(1024, index)).toFixed(2) +
        " " +
        units[index]
    );
}


// Load dashboard information
async function loadDashboard() {
    try {
        const response = await fetch("/api/drives");

        if (!response.ok) {
            throw new Error("Unable to fetch drive information");
        }

        drives = await response.json();

        const total = drives.reduce((sum, drive) => sum + drive.total, 0);
        const used = drives.reduce((sum, drive) => sum + drive.used, 0);
        const free = drives.reduce((sum, drive) => sum + drive.free, 0);

        document.getElementById("total-storage").textContent =
            formatBytes(total);

        document.getElementById("used-storage").textContent =
            formatBytes(used);

        document.getElementById("free-storage").textContent =
            formatBytes(free);

        document.getElementById("drive-count").textContent =
            drives.length;

        renderDriveCards();
        populateDriveSelect();
        populateAnalysisDriveSelects();
        loadSystemInformation();
        renderStorageChart();
        renderStorageSummary();
        renderAnalytics();
        const largestDrive = document.getElementById("largest-drive-select");
        if (!largestDrive.value && drives.length) {
            largestDrive.value = drives[0].name;
            await populateLargestFolderSelect(drives[0].name, drives[0].name);
        }
        const insightsDrive = document.getElementById("insights-drive-select");
        if (!insightsDrive.value && drives.length) {
            insightsDrive.value = drives[0].name;
            await populateInsightsFolderSelect(drives[0].name, drives[0].name);
        }
        const permissionsDrive = document.getElementById("permissions-drive-select");
        if (!permissionsDrive.value && drives.length) {
            permissionsDrive.value = drives[0].name;
            await populatePermissionsFolderSelect(drives[0].name, drives[0].name);
        }

    } catch (error) {
        console.error(error);

        document.getElementById("drive-container").textContent =
            "Unable to load drives. Please check the Flask server.";
    }
}

function populateAnalysisDriveSelects() {
    ["largest-drive-select", "insights-drive-select", "permissions-drive-select"].forEach(id => {
        const select = document.getElementById(id);
        const selected = select.value;
        select.replaceChildren(new Option("Select Drive", ""));
        drives.forEach(drive => select.add(new Option(drive.label || drive.name, drive.name)));
        if (drives.some(drive => drive.name === selected)) select.value = selected;
    });
}

async function loadSystemInformation() {
    const status = document.getElementById("system-info-status");
    status.textContent = "Refreshing system information...";
    try {
        const response = await fetch("/api/system-info");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load system information");
        renderSystemInformation(data);
        status.textContent = `Updated ${data.sampled_at}${data.telemetry_available ? "" : " · Install project dependencies for full CPU and memory telemetry."}`;
    } catch (error) {
        status.textContent = error.message;
    }
}

function appendSystemInfoRows(container, pairs) {
    container.replaceChildren();
    pairs.forEach(([label, value]) => {
        const row = document.createElement("div"); row.className = "summary-item";
        const key = document.createElement("span"); key.className = "summary-label"; key.textContent = label;
        const content = document.createElement("strong"); content.className = "summary-value"; content.textContent = value ?? "Unavailable";
        row.append(key, content); container.appendChild(row);
    });
}

function formatUptime(seconds) {
    if (seconds === null || seconds === undefined) return "Unavailable";
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${days}d ${hours}h ${minutes}m`;
}

function renderSystemInformation(data) {
    document.getElementById("profile-username").textContent = data.username || "User unavailable";
    document.getElementById("profile-hostname").textContent = data.hostname || "Computer unavailable";
    const os = data.operating_system;
    appendSystemInfoRows(document.getElementById("system-os-details"), [
        ["Operating system", `${os.name} ${os.release}`], ["Version", os.version], ["Architecture", os.architecture]
    ]);
    appendSystemInfoRows(document.getElementById("system-cpu-details"), [
        ["Hostname", data.hostname], ["Processor", data.processor],
        ["Physical cores", data.cpu_cores.physical], ["Logical cores", data.cpu_cores.logical]
    ]);
    const cpuUsage = data.cpu_usage_percent;
    document.getElementById("system-cpu-usage").textContent = cpuUsage === null ? "Unavailable" : `${cpuUsage.toFixed(1)}%`;
    document.getElementById("system-cpu-meter").style.width = `${Math.max(0, Math.min(100, cpuUsage || 0))}%`;

    const memory = data.memory;
    appendSystemInfoRows(document.getElementById("system-memory-details"), memory ? [
        ["Total RAM", formatBytes(memory.total)], ["Used RAM", formatBytes(memory.used)], ["Available RAM", formatBytes(memory.available)]
    ] : [["RAM", "Unavailable"]]);
    document.getElementById("system-memory-usage").textContent = memory ? `${memory.percent.toFixed(1)}%` : "Unavailable";
    document.getElementById("system-memory-meter").style.width = `${memory ? Math.max(0, Math.min(100, memory.percent)) : 0}%`;
    appendSystemInfoRows(document.getElementById("system-session-details"), [
        ["Current user", data.username], ["System uptime", formatUptime(data.uptime_seconds)]
    ]);

    document.getElementById("system-drive-count").textContent = `${data.drives.length} drive${data.drives.length === 1 ? "" : "s"}`;
    const driveContainer = document.getElementById("system-drive-details");
    driveContainer.replaceChildren();
    if (!data.drives.length) {
        driveContainer.textContent = "No available drives detected.";
        return;
    }
    data.drives.forEach(drive => {
        const item = document.createElement("div"); item.className = "system-drive-item";
        const heading = document.createElement("div"); heading.className = "system-drive-heading";
        const name = document.createElement("strong"); name.textContent = drive.label || drive.name;
        const percentage = drive.total ? drive.used / drive.total * 100 : 0;
        const percent = document.createElement("span"); percent.textContent = `${percentage.toFixed(1)}% used`;
        heading.append(name, percent);
        const track = document.createElement("div"); track.className = "progress-track";
        const fill = document.createElement("div"); fill.className = "progress-fill"; fill.style.width = `${percentage}%`;
        track.appendChild(fill);
        const figures = document.createElement("div"); figures.className = "system-drive-figures";
        figures.textContent = `${formatBytes(drive.used)} used · ${formatBytes(drive.free)} free · ${formatBytes(drive.total)} total`;
        item.append(heading, track, figures); driveContainer.appendChild(item);
    });
}


// Display drive cards
function renderDriveCards() {
    const container = document.getElementById("drive-container");
    container.replaceChildren();

    drives.forEach(drive => {
        const percentage = drive.total > 0
            ? (drive.used / drive.total) * 100
            : 0;

        const card = document.createElement("button");
        card.type = "button";
        card.className = "drive-card";
        card.setAttribute("aria-label", `Browse Drive ${drive.name} in FileScope`);
        card.addEventListener("click", () => showView("explorer", drive.name));

        const header = document.createElement("div");
        header.className = "drive-header";

        const name = document.createElement("div");
        name.className = "drive-name";

        const icon = document.createElement("div");
        icon.className = "drive-icon";
        icon.textContent = "▣";

        const details = document.createElement("div");

        const title = document.createElement("h3");
        title.textContent = drive.label || "Drive " + drive.name;

        const subtitle = document.createElement("p");
        subtitle.textContent = "Local Disk";

        details.append(title, subtitle);
        name.append(icon, details);

        const percent = document.createElement("span");
        percent.className = "drive-percent";
        percent.textContent = percentage.toFixed(1) + "%";

        header.append(name, percent);

        const track = document.createElement("div");
        track.className = "progress-track";

        const fill = document.createElement("div");
        fill.className = "progress-fill";
        fill.style.width = percentage + "%";

        track.appendChild(fill);

        const driveDetails = document.createElement("div");
        driveDetails.className = "drive-details";

        const used = document.createElement("span");
        used.textContent = formatBytes(drive.used) + " used";

        const total = document.createElement("span");
        total.textContent = formatBytes(drive.total) + " total";

        driveDetails.append(used, total);

        card.append(header, track, driveDetails);
        container.appendChild(card);
    });
}


// Create storage doughnut chart
function renderStorageChart() {
    const canvas = document.getElementById("storageChart");
    if (typeof Chart === "undefined") return;

    const totalUsed = drives.reduce(
        (sum, drive) => sum + drive.used, 0
    );

    const totalFree = drives.reduce(
        (sum, drive) => sum + drive.free, 0
    );

    if (storageChart) {
        storageChart.destroy();
    }

    storageChart = new Chart(canvas, {
        type: "doughnut",

        data: {
            labels: ["Used Storage", "Free Storage"],

            datasets: [{
                data: [totalUsed, totalFree],
                backgroundColor: ["#9875ff", "#40c99a"],
                borderWidth: 0,
                hoverOffset: 8
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "72%",

            plugins: {
                legend: {
                    position: "bottom",
                    labels: {
                        color: "#aab2c5",
                        padding: 20,
                        usePointStyle: true
                    }
                },

                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return context.label + ": " +
                                formatBytes(context.raw);
                        }
                    }
                }
            }
        }
    });
}


// Storage summary
function renderStorageSummary() {
    const container = document.getElementById("storage-summary");
    container.replaceChildren();

    const total = drives.reduce((sum, d) => sum + d.total, 0);
    const used = drives.reduce((sum, d) => sum + d.used, 0);
    const free = drives.reduce((sum, d) => sum + d.free, 0);

    const percentage = total > 0
        ? ((used / total) * 100).toFixed(1)
        : 0;

    const rows = [
        ["Total Capacity", formatBytes(total)],
        ["Used Space", formatBytes(used)],
        ["Available Space", formatBytes(free)],
        ["Utilization", percentage + "%"]
    ];

    rows.forEach(([label, value]) => {
        const row = document.createElement("div");
        row.className = "summary-item";

        const left = document.createElement("span");
        left.className = "summary-label";
        left.textContent = label;

        const right = document.createElement("span");
        right.className = "summary-value";
        right.textContent = value;

        row.append(left, right);
        container.appendChild(row);
    });
}


// Detailed drive analytics
function renderAnalytics() {
    const container = document.getElementById("analytics-drives");
    container.replaceChildren();

    drives.forEach(drive => {
        const percentage = drive.total > 0
            ? (drive.used / drive.total) * 100
            : 0;

        const item = document.createElement("div");
        item.className = "analytics-item";

        const label = document.createElement("p");
        label.textContent =
            drive.name + " — " + percentage.toFixed(1) + "% used";

        const track = document.createElement("div");
        track.className = "progress-track";

        const fill = document.createElement("div");
        fill.className = "progress-fill";
        fill.style.width = percentage + "%";

        track.appendChild(fill);

        const details = document.createElement("p");
        details.textContent =
            formatBytes(drive.used) + " used out of " +
            formatBytes(drive.total);

        item.append(label, track, details);
        container.appendChild(item);
    });
}


// Populate drive dropdown
function populateDriveSelect() {
    const select = document.getElementById("drive-select");
    const previousValue = select.value;

    select.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select Drive";

    select.appendChild(placeholder);

    drives.forEach(drive => {
        const option = document.createElement("option");
        option.value = drive.name;
        option.textContent = drive.label || drive.name;

        select.appendChild(option);
    });

    if (drives.some(d => d.name === previousValue)) {
        select.value = previousValue;
    }
}


// Browse a directory
async function browseDirectory(path) {
    if (!path) return;

    currentPath = path;

    document.getElementById("breadcrumb").textContent =
        "Loading directory...";

    const fileList = document.getElementById("file-list");

    const loadingRow = document.createElement("tr");
    const loadingCell = document.createElement("td");

    loadingCell.colSpan = 5;
    loadingCell.textContent = "Loading files...";

    loadingRow.appendChild(loadingCell);
    fileList.replaceChildren(loadingRow);

    try {
        const response = await fetch(
            "/api/browse?" + new URLSearchParams({ path })
        );

        const items = await response.json();

        if (!response.ok) {
            throw new Error(items.error || "Unable to access directory");
        }

        currentItems = items;

        renderBreadcrumb();
        renderFiles();

    } catch (error) {
        fileList.replaceChildren();

        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 5;
        cell.textContent = error.message;

        row.appendChild(cell);
        fileList.appendChild(row);
    }
}


// Display current location and parent navigation
function renderBreadcrumb() {
    const breadcrumb = document.getElementById("breadcrumb");
    breadcrumb.replaceChildren();

    const upButton = document.createElement("button");
    upButton.className = "folder-btn";
    upButton.textContent = "↑ Up";
    upButton.disabled = currentPath.length <= 3;

    upButton.addEventListener("click", () => {
        const parent = currentPath.replace(/[\\/]+$/, "");
        const index = Math.max(
            parent.lastIndexOf("\\"),
            parent.lastIndexOf("/")
        );

        if (index > 0) {
            browseDirectory(parent.substring(0, index + 1));
        }
    });

    const location = document.createElement("span");
    location.textContent = "   Current location: " + currentPath;

    breadcrumb.append(upButton, location);
}


// Render files and folders
function renderFiles() {
    const fileList = document.getElementById("file-list");
    fileList.replaceChildren();

    const search = document.getElementById("search-input")
        .value.trim().toLowerCase();

    const sortBy = document.getElementById("sort-select").value;

    let filtered = currentItems.filter(item =>
        item.name.toLowerCase().includes(search)
    );

    filtered.sort((a, b) => {
        if (a.type !== b.type) {
            return a.type === "Folder" ? -1 : 1;
        }

        if (sortBy === "size") {
            return b.size - a.size;
        }

        if (sortBy === "date") {
            const dateA = parseDate(a.modified);
            const dateB = parseDate(b.modified);
            return dateB - dateA;
        }

        return a.name.localeCompare(b.name);
    });

    if (filtered.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 5;
        cell.textContent = "No matching files or folders found.";

        row.appendChild(cell);
        fileList.appendChild(row);
        return;
    }

    filtered.forEach(item => {
        const row = document.createElement("tr");

        const nameCell = document.createElement("td");
        const nameWrapper = document.createElement("div");
        nameWrapper.className = "file-name";

        const icon = document.createElement("span");
        icon.textContent = item.type === "Folder" ? "📁" : "📄";

        const name = document.createElement("span");
        name.textContent = item.name;

        if (item.type === "Folder") {
            const button = document.createElement("button");
            button.className = "folder-btn";
            button.textContent = item.name;

            button.addEventListener("click", () => {
                browseDirectory(item.path);
            });

            nameWrapper.append(icon, button);
        } else {
            nameWrapper.append(icon, name);
        }

        nameCell.appendChild(nameWrapper);

        const typeCell = document.createElement("td");
        typeCell.textContent = item.type === "Folder"
            ? "Folder"
            : describeFileType(item.extension);

        const extensionCell = document.createElement("td");
        extensionCell.textContent = item.type === "Folder"
            ? "--"
            : (item.extension || "--");

        const sizeCell = document.createElement("td");
        sizeCell.textContent = item.type === "Folder"
            ? "--"
            : formatBytes(item.size);

        const dateCell = document.createElement("td");
        dateCell.textContent = item.modified;

        row.append(nameCell, typeCell, extensionCell, sizeCell, dateCell);
        fileList.appendChild(row);
    });
}


// Turn a file extension into a readable format or category.
function describeFileType(extension) {
    const ext = (extension || "").toLowerCase().replace(/^\./, "");
    const labels = {
        pdf: "PDF Document",
        doc: "Word Document",
        docx: "Word Document",
        odt: "OpenDocument Text",
        rtf: "Rich Text Document",
        txt: "Text Document",
        md: "Markdown Document",
        xls: "Excel Spreadsheet",
        xlsx: "Excel Spreadsheet",
        csv: "CSV Spreadsheet",
        ods: "OpenDocument Spreadsheet",
        ppt: "PowerPoint Presentation",
        pptx: "PowerPoint Presentation",
        odp: "OpenDocument Presentation",
        jpg: "Image",
        jpeg: "Image",
        png: "Image",
        gif: "Image",
        bmp: "Image",
        webp: "Image",
        svg: "SVG Image",
        tif: "Image",
        tiff: "Image",
        ico: "Icon Image",
        mp4: "Video",
        mov: "Video",
        avi: "Video",
        mkv: "Video",
        webm: "Video",
        wmv: "Video",
        m4v: "Video",
        mp3: "Audio",
        wav: "Audio",
        flac: "Audio",
        aac: "Audio",
        ogg: "Audio",
        m4a: "Audio",
        zip: "ZIP Archive",
        rar: "RAR Archive",
        "7z": "7-Zip Archive",
        tar: "TAR Archive",
        gz: "GZIP Archive",
        exe: "Application",
        msi: "Installer",
        apk: "Android Application",
        html: "HTML Document",
        htm: "HTML Document",
        css: "CSS Stylesheet",
        js: "JavaScript File",
        json: "JSON File",
        py: "Python File",
        java: "Java File",
        c: "C Source File",
        cpp: "C++ Source File",
        xml: "XML File"
    };

    if (!ext) return "File";
    return labels[ext] || `${ext.toUpperCase()} File`;
}


// Parse backend date format
function parseDate(dateString) {
    const [date, time] = dateString.split(" ");
    const [day, month, year] = date.split("-");

    return new Date(
        `${year}-${month}-${day}T${time}:00`
    ).getTime();
}


// Navigation between dashboard pages
function showView(view, drivePath = "") {
    document.querySelectorAll(".nav-link").forEach(nav => {
        nav.classList.toggle("active", nav.dataset.view === view);
    });

    document.querySelectorAll(".page-view").forEach(section => {
        section.classList.toggle("hidden", section.id !== view + "-view");
    });

    const titles = {
        dashboard: "Dashboard",
        explorer: "File Explorer",
        analytics: "Storage Analytics",
        "largest-files": "Largest Files",
        "file-insights": "File Insights",
        permissions: "Permissions & Attributes",
        "system-information": "System Information",
        about: "About FileScope"
    };
    document.getElementById("page-title").textContent = titles[view];

    if (view === "system-information") loadSystemInformation();

    if (drivePath) {
        document.getElementById("drive-select").value = drivePath;
        browseDirectory(drivePath);
    } else if (view === "explorer" && !currentPath && drives.length) {
        document.getElementById("drive-select").value = drives[0].name;
        browseDirectory(drives[0].name);
    }
}

async function runDriveAnalysis(selectId, resultsId, mode) {
    const path = document.getElementById(selectId).value;
    const results = document.getElementById(resultsId);
    if (!path) {
        results.textContent = "Select a drive first.";
        return;
    }
    results.textContent = "Analyzing drive. This may take a while...";
    try {
        const response = await fetch("/api/analytics?" + new URLSearchParams({ path }));
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to analyze drive");
        results.replaceChildren();
        if (mode === "largest") {
            if (!data.largest_files.length) {
                results.textContent = "No files found.";
                return;
            }
            const table = document.createElement("table");
            const head = table.createTHead().insertRow();
            ["File", "Size", "Location"].forEach(label => {
                const th = document.createElement("th"); th.textContent = label; head.appendChild(th);
            });
            const body = table.createTBody();
            data.largest_files.forEach(file => {
                const row = body.insertRow();
                [file.name, formatBytes(file.size), file.path].forEach(value => {
                    const cell = row.insertCell(); cell.textContent = value;
                });
            });
            results.appendChild(table);
        } else {
            const summary = document.createElement("p");
            summary.textContent = `${data.total_files} files · ${data.total_folders} folders · ${formatBytes(data.total_size)} total`;
            results.appendChild(summary);
            const table = document.createElement("table");
            const head = table.createTHead().insertRow();
            ["Format", "Files", "Storage"].forEach(label => {
                const th = document.createElement("th"); th.textContent = label; head.appendChild(th);
            });
            const body = table.createTBody();
            data.extensions.forEach(format => {
                const row = body.insertRow();
                [format.extension, format.count, formatBytes(format.size)].forEach(value => {
                    const cell = row.insertCell(); cell.textContent = value;
                });
            });
            results.appendChild(table);
        }
    } catch (error) {
        results.textContent = error.message;
    }
}

document.getElementById("largest-scan-btn").addEventListener("click", () =>
    scanLargestFiles());
document.getElementById("insights-scan-btn").addEventListener("click", () =>
    scanFileInsights());

document.getElementById("insights-drive-select").addEventListener("change", event => {
    populateInsightsFolderSelect(event.target.value, event.target.value);
});
document.getElementById("insights-folder-select").addEventListener("change", async event => {
    const selectedPath = event.target.value;
    if (!selectedPath) return;
    await populateInsightsFolderSelect(document.getElementById("insights-drive-select").value, selectedPath);
    document.getElementById("insights-scan-status").textContent = `Selected ${selectedPath}. Click Scan to analyze it.`;
});
document.getElementById("use-current-insights-folder-btn").addEventListener("click", () => {
    if (!currentPath) {
        document.getElementById("insights-scan-status").textContent = "Browse to a folder in File Explorer first.";
        return;
    }
    const driveRoot = drives.find(drive => currentPath.toLowerCase().startsWith(drive.name.toLowerCase()))?.name;
    if (!driveRoot) {
        document.getElementById("insights-scan-status").textContent = "The current folder is not on an available drive.";
        return;
    }
    document.getElementById("insights-drive-select").value = driveRoot;
    populateInsightsFolderSelect(driveRoot, currentPath);
});
document.getElementById("insights-category-filter").addEventListener("change", renderInsightExtensions);

document.getElementById("permissions-scan-btn").addEventListener("click", scanPermissions);
document.getElementById("permissions-filter").addEventListener("change", renderPermissionsTable);
document.getElementById("permissions-drive-select").addEventListener("change", event => {
    populatePermissionsFolderSelect(event.target.value, event.target.value);
});
document.getElementById("permissions-folder-select").addEventListener("change", async event => {
    const selectedPath = event.target.value;
    if (!selectedPath) return;
    await populatePermissionsFolderSelect(document.getElementById("permissions-drive-select").value, selectedPath);
    document.getElementById("permissions-scan-status").textContent = `Selected ${selectedPath}. Click Scan to inspect permissions.`;
});
document.getElementById("use-current-permissions-folder-btn").addEventListener("click", () => {
    if (!currentPath) {
        document.getElementById("permissions-scan-status").textContent = "Browse to a folder in File Explorer first.";
        return;
    }
    const driveRoot = drives.find(drive => currentPath.toLowerCase().startsWith(drive.name.toLowerCase()))?.name;
    if (!driveRoot) {
        document.getElementById("permissions-scan-status").textContent = "The current folder is not on an available drive.";
        return;
    }
    document.getElementById("permissions-drive-select").value = driveRoot;
    populatePermissionsFolderSelect(driveRoot, currentPath);
});

document.getElementById("largest-drive-select").addEventListener("change", event => {
    populateLargestFolderSelect(event.target.value, event.target.value);
});
document.getElementById("use-current-folder-btn").addEventListener("click", () => {
    if (!currentPath) {
        document.getElementById("largest-scan-status").textContent = "Browse to a folder in File Explorer first.";
        return;
    }
    const driveRoot = drives.find(drive => currentPath.toLowerCase().startsWith(drive.name.toLowerCase()))?.name;
    if (!driveRoot) {
        document.getElementById("largest-scan-status").textContent = "The current folder is not on an available drive.";
        return;
    }
    document.getElementById("largest-drive-select").value = driveRoot;
    populateLargestFolderSelect(driveRoot, currentPath);
});
document.getElementById("largest-folder-select").addEventListener("change", async event => {
    const selectedPath = event.target.value;
    if (!selectedPath) return;
    const driveRoot = document.getElementById("largest-drive-select").value;
    await populateLargestFolderSelect(driveRoot, selectedPath);
    document.getElementById("largest-scan-status").textContent = `Selected ${selectedPath}. Click Scan to find its largest files.`;
});
document.getElementById("largest-limit-select").addEventListener("change", scanLargestFiles);
document.getElementById("largest-category-select").addEventListener("change", scanLargestFiles);

async function scanLargestFiles() {
    const requestId = ++largestScanRequest;
    const path = document.getElementById("largest-folder-select").value;
    const limit = document.getElementById("largest-limit-select").value;
    const category = document.getElementById("largest-category-select").value;
    const status = document.getElementById("largest-scan-status");
    const results = document.getElementById("largest-files-results");
    if (!path) {
        status.textContent = "Choose a drive or enter a folder path first.";
        return;
    }
    const scanButton = document.getElementById("largest-scan-btn");
    scanButton.disabled = true;
    status.textContent = `Starting scan of ${path}...`;
    results.replaceChildren();
    const loading = results.insertRow();
    const loadingCell = loading.insertCell();
    loadingCell.colSpan = 6;
    loadingCell.textContent = "Scanning files...";
    try {
        const response = await fetch("/api/largest-files/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path, limit, category })
        });
        const started = await response.json();
        if (!response.ok) throw new Error(started.error || "Unable to start scan");
        const startedAt = Date.now();
        let data;
        while (requestId === largestScanRequest) {
            await new Promise(resolve => setTimeout(resolve, 900));
            const statusResponse = await fetch(`/api/largest-files/status/${started.job_id}`);
            const scan = await statusResponse.json();
            if (!statusResponse.ok) throw new Error(scan.error || "Unable to read scan status");
            if (scan.done) {
                if (scan.error) throw new Error(scan.error);
                data = scan.result;
                break;
            }
            const seconds = Math.floor((Date.now() - startedAt) / 1000);
            status.textContent = `Scanning ${path} recursively... ${seconds}s elapsed. You can leave this page open while it finishes.`;
        }
        if (requestId !== largestScanRequest) return;
        renderLargestFileSummary(data);
        renderLargestFileRows(data.files);
        renderLargestFilesChart(data.files);
        const categoryText = category === "all" ? "all categories" : category;
        status.textContent = `Scanned ${data.path} · showing ${data.files.length} ${categoryText}${data.scan_errors ? ` · skipped ${data.scan_errors} inaccessible files` : ""}`;
    } catch (error) {
        if (requestId !== largestScanRequest) return;
        status.textContent = error.message;
        results.replaceChildren();
        const row = results.insertRow();
        const cell = row.insertCell(); cell.colSpan = 6; cell.textContent = error.message;
        renderLargestFilesChart([]);
    } finally {
        if (requestId === largestScanRequest) scanButton.disabled = false;
    }
}

async function populateLargestFolderSelect(driveRoot, selectedPath = driveRoot) {
    const select = document.getElementById("largest-folder-select");
    select.replaceChildren();
    if (!driveRoot) {
        select.add(new Option("Choose a drive first", ""));
        return;
    }

    const rootPath = driveRoot.endsWith("\\") || driveRoot.endsWith("/")
        ? driveRoot
        : driveRoot + "\\";
    const current = selectedPath || rootPath;
    select.add(new Option(`Drive root (${rootPath})`, rootPath));
    if (current.toLowerCase() !== rootPath.toLowerCase()) {
        const withoutTrailingSlash = current.replace(/[\\/]+$/, "");
        const parentIndex = Math.max(withoutTrailingSlash.lastIndexOf("\\"), withoutTrailingSlash.lastIndexOf("/"));
        const parentPath = parentIndex >= 2 ? withoutTrailingSlash.substring(0, parentIndex + 1) : rootPath;
        select.add(new Option(`.. Parent folder (${parentPath})`, parentPath));
        select.add(new Option(`Current folder (${current})`, current));
    }

    try {
        const response = await fetch("/api/browse?" + new URLSearchParams({ path: current }));
        const items = await response.json();
        if (!response.ok) throw new Error(items.error || "Unable to list folders");
        items.filter(item => item.type === "Folder").forEach(item => {
            select.add(new Option(item.name, item.path));
        });
        select.value = current;
        if (!select.value) select.value = rootPath;
    } catch (error) {
        select.replaceChildren(new Option(error.message, ""));
    }
}

async function populateInsightsFolderSelect(driveRoot, selectedPath = driveRoot) {
    const select = document.getElementById("insights-folder-select");
    select.replaceChildren();
    if (!driveRoot) {
        select.add(new Option("Choose a drive first", ""));
        return;
    }
    const rootPath = driveRoot.endsWith("\\") || driveRoot.endsWith("/") ? driveRoot : driveRoot + "\\";
    const current = selectedPath || rootPath;
    select.add(new Option(`Drive root (${rootPath})`, rootPath));
    if (current.toLowerCase() !== rootPath.toLowerCase()) {
        const trimmed = current.replace(/[\\/]+$/, "");
        const index = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
        const parentPath = index >= 2 ? trimmed.substring(0, index + 1) : rootPath;
        select.add(new Option(`.. Parent folder (${parentPath})`, parentPath));
        select.add(new Option(`Current folder (${current})`, current));
    }
    try {
        const response = await fetch("/api/browse?" + new URLSearchParams({ path: current }));
        const items = await response.json();
        if (!response.ok) throw new Error(items.error || "Unable to list folders");
        items.filter(item => item.type === "Folder").forEach(item => select.add(new Option(item.name, item.path)));
        select.value = current;
        if (!select.value) select.value = rootPath;
    } catch (error) {
        select.replaceChildren(new Option(error.message, ""));
    }
}

async function populatePermissionsFolderSelect(driveRoot, selectedPath = driveRoot) {
    const select = document.getElementById("permissions-folder-select");
    select.replaceChildren();
    if (!driveRoot) {
        select.add(new Option("Choose a drive first", ""));
        return;
    }
    const rootPath = driveRoot.endsWith("\\") || driveRoot.endsWith("/") ? driveRoot : driveRoot + "\\";
    const current = selectedPath || rootPath;
    select.add(new Option(`Drive root (${rootPath})`, rootPath));
    if (current.toLowerCase() !== rootPath.toLowerCase()) {
        const trimmed = current.replace(/[\\/]+$/, "");
        const index = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
        const parentPath = index >= 2 ? trimmed.substring(0, index + 1) : rootPath;
        select.add(new Option(`.. Parent folder (${parentPath})`, parentPath));
        select.add(new Option(`Current folder (${current})`, current));
    }
    try {
        const response = await fetch("/api/browse?" + new URLSearchParams({ path: current }));
        const items = await response.json();
        if (!response.ok) throw new Error(items.error || "Unable to list folders");
        items.filter(item => item.type === "Folder").forEach(item => select.add(new Option(item.name, item.path)));
        select.value = current;
        if (!select.value) select.value = rootPath;
    } catch (error) {
        select.replaceChildren(new Option(error.message, ""));
    }
}

async function scanPermissions() {
    const requestId = ++permissionsScanRequest;
    const path = document.getElementById("permissions-folder-select").value;
    const status = document.getElementById("permissions-scan-status");
    const button = document.getElementById("permissions-scan-btn");
    if (!path) {
        status.textContent = "Choose a drive or folder first.";
        return;
    }
    button.disabled = true;
    status.textContent = `Starting permissions scan of ${path}...`;
    try {
        const response = await fetch("/api/permissions/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path })
        });
        const started = await response.json();
        if (!response.ok) throw new Error(started.error || "Unable to start scan");
        const startedAt = Date.now();
        while (requestId === permissionsScanRequest) {
            await new Promise(resolve => setTimeout(resolve, 900));
            const statusResponse = await fetch(`/api/permissions/status/${started.job_id}`);
            const scan = await statusResponse.json();
            if (!statusResponse.ok) throw new Error(scan.error || "Unable to read scan status");
            if (scan.done) {
                if (scan.error) throw new Error(scan.error);
                permissionsData = scan.result;
                renderPermissions(permissionsData);
                status.textContent = `Scanned ${scan.result.path} · skipped ${scan.result.scan_errors} inaccessible items.`;
                break;
            }
            status.textContent = `Scanning ${path} recursively... ${Math.floor((Date.now() - startedAt) / 1000)}s elapsed.`;
        }
    } catch (error) {
        if (requestId === permissionsScanRequest) status.textContent = error.message;
    } finally {
        if (requestId === permissionsScanRequest) button.disabled = false;
    }
}

function renderPermissions(data) {
    document.getElementById("permissions-total-files").textContent = data.totals.files.toLocaleString();
    document.getElementById("permissions-readonly-count").textContent = data.totals.read_only.toLocaleString();
    document.getElementById("permissions-hidden-count").textContent = data.totals.hidden.toLocaleString();
    document.getElementById("permissions-executable-count").textContent = data.totals.executable.toLocaleString();
    document.getElementById("permissions-table-note").textContent = data.entries_returned < data.totals.files + data.totals.folders
        ? `Showing the first ${data.entries_returned.toLocaleString()} of ${(data.totals.files + data.totals.folders).toLocaleString()} entries. Choose a narrower folder to inspect more precisely.`
        : `${data.entries_returned.toLocaleString()} entries available. Attributes marked “Unavailable” are not exposed by this filesystem.`;
    renderPermissionsTable();
}

function renderPermissionsTable() {
    const body = document.getElementById("permissions-results");
    body.replaceChildren();
    if (!permissionsData) {
        const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan = 10; cell.textContent = "Scan a drive or folder to list its files and folders."; return;
    }
    const filter = document.getElementById("permissions-filter").value;
    const visible = permissionsData.entries.filter(entry => {
        if (filter === "all") return true;
        if (filter === "folders") return entry.is_folder;
        if (filter === "no_write") return !entry.access.write;
        if (filter === "no_read") return !entry.access.read;
        if (filter === "no_execute") return !entry.access.execute;
        return entry[filter] === true;
    });
    if (!visible.length) {
        const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan = 10; cell.textContent = "No entries match this filter."; return;
    }
    visible.forEach(entry => {
        const row = body.insertRow();
        row.className = "permissions-entry-row";
        row.tabIndex = 0;
        const attrNames = [
            ["read_only", "Read-only"], ["hidden", "Hidden"], ["system", "System"], ["archive", "Archive"], ["executable", "Executable"]
        ];
        const attributes = attrNames.filter(([key]) => entry[key] === true).map(([, label]) => label);
        [entry.name, entry.is_folder ? "Folder" : formatMimeType(entry.type), entry.permissions,
            entry.access.read ? "Yes" : "No", entry.access.write ? "Yes" : "No", entry.access.execute ? "Yes" : "No",
            attributes.length ? attributes.join(", ") : "—", entry.is_folder ? "—" : formatBytes(entry.size),
            entry.created || "Unavailable", entry.modified
        ].forEach(value => { const cell = row.insertCell(); cell.textContent = value; });
        const inspect = () => renderPermissionDetails(entry);
        row.addEventListener("click", inspect);
        row.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inspect(); }
        });
    });
}

function renderPermissionDetails(entry) {
    const panel = document.getElementById("permissions-file-details");
    panel.replaceChildren();
    const heading = document.createElement("h3"); heading.textContent = "Entry Details"; panel.appendChild(heading);
    const attributes = [
        ["Read-only", entry.read_only], ["Hidden", entry.hidden], ["System", entry.system], ["Archive", entry.archive], ["Executable", entry.executable]
    ];
    const details = [
        ["Name", entry.name], ["Kind", entry.is_folder ? "Folder" : formatMimeType(entry.type)], ["Type", entry.type],
        ["Size", entry.is_folder ? "—" : formatBytes(entry.size)], ["Permissions", entry.permissions],
        ["Read access", entry.access.read ? "Yes" : "No"], ["Write access", entry.access.write ? "Yes" : "No"],
        ["Execute access", entry.access.execute ? "Yes" : "No"],
        ...attributes.map(([label, value]) => [label, value === null ? "Unavailable" : (value ? "Yes" : "No")]),
        ["Creation date", entry.created || "Unavailable"], ["Last modified", entry.modified], ["Full path", entry.path]
    ];
    details.forEach(([label, value]) => {
        const row = document.createElement("div"); row.className = "summary-item";
        const key = document.createElement("span"); key.className = "summary-label"; key.textContent = label;
        const detail = document.createElement("span"); detail.className = "summary-value"; detail.textContent = value;
        row.append(key, detail); panel.appendChild(row);
    });
}

async function scanFileInsights() {
    const requestId = ++insightsScanRequest;
    const path = document.getElementById("insights-folder-select").value;
    const status = document.getElementById("insights-scan-status");
    const button = document.getElementById("insights-scan-btn");
    if (!path) {
        status.textContent = "Choose a drive or folder first.";
        return;
    }
    button.disabled = true;
    status.textContent = `Starting scan of ${path}...`;
    try {
        const response = await fetch("/api/file-insights/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path })
        });
        const started = await response.json();
        if (!response.ok) throw new Error(started.error || "Unable to start scan");
        const startedAt = Date.now();
        while (requestId === insightsScanRequest) {
            await new Promise(resolve => setTimeout(resolve, 900));
            const statusResponse = await fetch(`/api/file-insights/status/${started.job_id}`);
            const scan = await statusResponse.json();
            if (!statusResponse.ok) throw new Error(scan.error || "Unable to read scan status");
            if (scan.done) {
                if (scan.error) throw new Error(scan.error);
                insightsData = scan.result;
                renderFileInsights(insightsData);
                status.textContent = `Scanned ${scan.result.path} · ${scan.result.scan_errors || 0} inaccessible items skipped.`;
                break;
            }
            status.textContent = `Scanning ${path} recursively... ${Math.floor((Date.now() - startedAt) / 1000)}s elapsed.`;
        }
    } catch (error) {
        if (requestId === insightsScanRequest) status.textContent = error.message;
    } finally {
        if (requestId === insightsScanRequest) button.disabled = false;
    }
}

function renderFileInsights(data) {
    document.getElementById("insights-total-files").textContent = data.total_files.toLocaleString();
    document.getElementById("insights-total-folders").textContent = data.total_folders.toLocaleString();
    document.getElementById("insights-unique-extensions").textContent = data.extensions.length.toLocaleString();
    document.getElementById("insights-total-size").textContent = formatBytes(data.total_size);
    renderInsightCategoryCards(data.categories);
    renderInsightCharts(data.categories);
    renderInsightExtensions();
}

function renderInsightCategoryCards(categories) {
    const container = document.getElementById("insights-category-cards");
    container.replaceChildren();
    const labels = { documents: "Documents", images: "Images", videos: "Videos", audio: "Audio", archives: "Archives", code: "Code", others: "Others" };
    categories.forEach(category => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "insight-category-card";
        card.addEventListener("click", () => {
            document.getElementById("insights-category-filter").value = category.category;
            renderInsightExtensions();
        });
        const name = document.createElement("span"); name.className = "insight-category-name"; name.textContent = labels[category.category] || category.category;
        const count = document.createElement("strong"); count.textContent = `${category.count.toLocaleString()} files`;
        const size = document.createElement("span"); size.textContent = formatBytes(category.size);
        card.append(name, count, size);
        container.appendChild(card);
    });
}

function renderInsightCharts(categories) {
    if (typeof Chart === "undefined") return;
    const labels = categories.map(item => item.category[0].toUpperCase() + item.category.slice(1));
    const colors = ["#9875ff", "#579cff", "#f5a65b", "#40c99a", "#e878a5", "#68c7d3", "#8993a8"];
    if (insightsDoughnutChart) insightsDoughnutChart.destroy();
    if (insightsStorageChart) insightsStorageChart.destroy();
    insightsDoughnutChart = new Chart(document.getElementById("insights-doughnut-chart"), {
        type: "doughnut",
        data: { labels, datasets: [{ data: categories.map(item => item.count), backgroundColor: colors, borderWidth: 0 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: "62%", plugins: { legend: { position: "bottom", labels: { color: "#aab2c5", usePointStyle: true, padding: 14 } } } }
    });
    insightsStorageChart = new Chart(document.getElementById("insights-storage-chart"), {
        type: "bar",
        data: { labels, datasets: [{ label: "Storage", data: categories.map(item => item.size), backgroundColor: colors, borderRadius: 5 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => formatBytes(context.raw) } } }, scales: { x: { ticks: { color: "#aab2c5" }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: "#aab2c5", callback: value => formatBytes(value) }, grid: { color: "#252d40" } } } }
    });
}

function renderInsightExtensions() {
    const body = document.getElementById("file-insights-results");
    body.replaceChildren();
    if (!insightsData) {
        const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan = 4; cell.textContent = "Scan a drive or folder to view its file insights."; return;
    }
    const selectedCategory = document.getElementById("insights-category-filter").value;
    const rows = insightsData.extensions.filter(item => selectedCategory === "all" || item.category === selectedCategory);
    if (!rows.length) {
        const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan = 4; cell.textContent = "No extensions found for this category."; return;
    }
    rows.forEach(item => {
        const row = body.insertRow();
        [item.extension, item.category[0].toUpperCase() + item.category.slice(1), item.count.toLocaleString(), formatBytes(item.size)].forEach(value => {
            const cell = row.insertCell(); cell.textContent = value;
        });
    });
}

function renderLargestFileSummary(data) {
    document.getElementById("largest-total-files").textContent = data.total_files.toLocaleString();
    document.getElementById("largest-total-size").textContent = formatBytes(data.total_size);
    document.getElementById("largest-largest-file").textContent = data.largest_file?.name || "—";
    document.getElementById("largest-largest-size").textContent = data.largest_file ? formatBytes(data.largest_file.size) : "No files found";
    document.getElementById("largest-average-size").textContent = formatBytes(data.average_size);
}

function renderLargestFileRows(files) {
    const body = document.getElementById("largest-files-results");
    body.replaceChildren();
    if (!files.length) {
        const row = body.insertRow(); const cell = row.insertCell();
        cell.colSpan = 6; cell.textContent = "No files match this category."; return;
    }
    files.forEach(file => {
        const row = body.insertRow();
        row.className = "largest-file-row";
        row.tabIndex = 0;
        row.setAttribute("aria-label", `Show details for ${file.name}`);
        [file.name, formatMimeType(file.type), file.extension, formatBytes(file.size), file.path, file.modified].forEach(value => {
            const cell = row.insertCell(); cell.textContent = value;
        });
        const showDetails = () => renderLargestFileDetails(file);
        row.addEventListener("click", showDetails);
        row.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showDetails(); }
        });
    });
}

function formatMimeType(mimeType) {
    if (!mimeType || mimeType === "File" || mimeType === "application/octet-stream") return "File";
    const [major, subtype] = mimeType.split("/");
    const families = { image: "Image", video: "Video", audio: "Audio" };
    if (families[major]) return families[major];
    if (mimeType === "application/pdf") return "PDF Document";
    if (/word|msword/.test(mimeType)) return "Word Document";
    if (/spreadsheet|excel/.test(mimeType)) return "Spreadsheet";
    if (/presentation|powerpoint/.test(mimeType)) return "Presentation";
    return (subtype || major).replace(/^x-/, "").toUpperCase() + " File";
}

function renderLargestFileDetails(file) {
    const panel = document.getElementById("largest-file-details");
    panel.replaceChildren();
    const heading = document.createElement("h3"); heading.textContent = "File Details";
    panel.appendChild(heading);
    [["Name", file.name], ["Type", formatMimeType(file.type)], ["MIME type", file.type], ["Extension", file.extension], ["Size", formatBytes(file.size)], ["Location", file.path], ["Last modified", file.modified], ["Category", file.category]].forEach(([label, value]) => {
        const row = document.createElement("div"); row.className = "summary-item";
        const key = document.createElement("span"); key.className = "summary-label"; key.textContent = label;
        const detail = document.createElement("span"); detail.className = "summary-value"; detail.textContent = value;
        row.append(key, detail); panel.appendChild(row);
    });
}

function renderLargestFilesChart(files) {
    const canvas = document.getElementById("largest-files-chart");
    document.querySelector(".largest-chart-wrap").style.height = `${Math.max(280, Math.min(1200, files.length * 32))}px`;
    if (largestFilesChart) largestFilesChart.destroy();
    if (typeof Chart === "undefined") {
        largestFilesChart = null;
        return;
    }
    largestFilesChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: files.map(file => file.name),
            datasets: [{ label: "File size", data: files.map(file => file.size), backgroundColor: "#9875ff", borderRadius: 5 }]
        },
        options: {
            indexAxis: "y", responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => formatBytes(context.raw) } } },
            scales: {
                x: { ticks: { color: "#aab2c5", callback: value => formatBytes(value) }, grid: { color: "#252d40" } },
                y: { ticks: { color: "#aab2c5", autoSkip: false }, grid: { display: false } }
            }
        }
    });
}

document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", event => {
        event.preventDefault();
        showView(link.dataset.view);
    });
});

document.getElementById("home-logo").addEventListener("click", event => {
    event.preventDefault();
    showView("dashboard");
});

document.getElementById("system-info-refresh-btn")
    .addEventListener("click", loadSystemInformation);

function closeProfilePopover(returnFocus = false) {
    const button = document.getElementById("profile-button");
    const popover = document.getElementById("profile-popover");
    popover.classList.add("hidden");
    button.setAttribute("aria-expanded", "false");
    if (returnFocus) button.focus();
}

document.getElementById("profile-button").addEventListener("click", () => {
    const button = document.getElementById("profile-button");
    const popover = document.getElementById("profile-popover");
    const willOpen = popover.classList.contains("hidden");
    popover.classList.toggle("hidden", !willOpen);
    button.setAttribute("aria-expanded", String(willOpen));
});

document.querySelectorAll("[data-profile-view]").forEach(link => {
    link.addEventListener("click", () => {
        showView(link.dataset.profileView);
        closeProfilePopover(true);
    });
});

document.getElementById("profile-settings-toggle").addEventListener("click", event => {
    const panel = document.getElementById("profile-settings");
    const expanded = event.currentTarget.getAttribute("aria-expanded") === "true";
    event.currentTarget.setAttribute("aria-expanded", String(!expanded));
    panel.classList.toggle("hidden", expanded);
});

const compactModeToggle = document.getElementById("compact-mode-toggle");
try {
    compactModeToggle.checked = localStorage.getItem("filescope.compact-mode") === "true";
} catch (_error) {
    compactModeToggle.checked = false;
}
document.body.classList.toggle("compact-mode", compactModeToggle.checked);
compactModeToggle.addEventListener("change", () => {
    document.body.classList.toggle("compact-mode", compactModeToggle.checked);
    try {
        localStorage.setItem("filescope.compact-mode", String(compactModeToggle.checked));
    } catch (_error) {
        // The setting still applies for this page load if storage is unavailable.
    }
});

document.addEventListener("click", event => {
    if (!event.target.closest(".profile-menu-wrap")) closeProfilePopover();
});
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !document.getElementById("profile-popover").classList.contains("hidden")) {
        closeProfilePopover(true);
    }
});


// Drive selection
document.getElementById("drive-select")
    .addEventListener("change", event => {
        if (event.target.value) {
            browseDirectory(event.target.value);
        }
    });


// Search button
document.getElementById("search-btn")
    .addEventListener("click", renderFiles);


// Search on Enter
document.getElementById("search-input")
    .addEventListener("keydown", event => {
        if (event.key === "Enter") {
            renderFiles();
        }
    });


// Sort selection
document.getElementById("sort-select")
    .addEventListener("change", renderFiles);


// Initialize application
document.addEventListener("DOMContentLoaded", loadDashboard);
