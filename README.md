# File System Analyzer

A Java-based Operating Systems mini-project that analyzes and explores the file system of a computer. It provides information about files, directories, storage usage, permissions, and file attributes through a user-friendly graphical interface.

## Overview

The File System Analyzer is designed to help users understand and monitor their computer's file system. It allows users to explore directories, inspect file properties, search for files, sort files based on different attributes, and view disk usage statistics.

The project demonstrates fundamental Operating System concepts related to file management, directory structures, file permissions, and secondary storage.

## Features

- **File Explorer:** Browse files and directories with hierarchical navigation.
- **File Information:** View file names, extensions, sizes, and types.
- **Directory Analysis:** Explore folder structures and calculate directory sizes.
- **File Search:** Search for files by name and extension.
- **Sorting:** Sort files by name, size, and last modified date.
- **File Permissions:** View read, write, and execute permissions where supported.
- **File Attributes:** Display file metadata, including modification dates and hidden status.
- **Disk Usage Statistics:** View total, used, and available disk space.
- **Largest Files:** Identify files consuming the most storage.

## Technologies Used

| Technology | Purpose |
|---|---|
| Java | Core programming language |
| Java Swing | Graphical User Interface |
| Java File API | File and directory operations |
| Java NIO (`java.nio.file`) | File attributes and permissions |
| FileStore API | Disk storage statistics |
| VS Code / IntelliJ IDEA | Development environment |

## Project Structure

```text
FileSystemAnalyzer/
│
├── src/
│   ├── Main.java
│   ├── FileExplorer.java
│   ├── FileAnalyzer.java
│   ├── FileSearch.java
│   ├── DiskAnalyzer.java
│   └── FileAttributes.java
│
├── assets/
│   └── icons/
│
├── README.md
└── .gitignore
```

*Note: The structure is a suggested organization and can be adjusted according to the final implementation.*

## Installation and Setup

### Prerequisites

- Java Development Kit (JDK 17 or later recommended).
- VS Code or IntelliJ IDEA.
- A Windows, Linux, or macOS system.

### Steps to Run

1. Clone the repository:

```bash
git clone <repository-url>
```

2. Navigate to the project directory:

```bash
cd FileSystemAnalyzer
```

3. Compile the Java source files:

```bash
javac -d out src/*.java
```

4. Run the application:

```bash
java -cp out Main
```

## Operating System Concepts Demonstrated

This project demonstrates the following OS concepts:

1. **File Management:** Accessing and managing file information.
2. **Directory Structure:** Traversing hierarchical directory systems.
3. **File Permissions:** Examining file access permissions.
4. **Secondary Storage Management:** Analyzing disk space and storage utilization.
5. **File Attributes:** Retrieving metadata such as file size and timestamps.
6. **Directory Traversal:** Exploring directories and their contents recursively.

## Applications

- Monitoring disk space utilization.
- Identifying large files and folders.
- Exploring directory structures.
- Inspecting file properties and permissions.
- Understanding file system organization.

## Limitations

- Access to certain system directories may be restricted.
- Permission information may vary across operating systems.
- Scanning very large directories may take additional time.
- Some file attributes may not be supported on every file system.

## Future Enhancements

- Graphical storage distribution charts.
- Duplicate file detection.
- File type-based storage analysis.
- Exporting analysis reports.
- Advanced filtering and sorting.
- Cross-platform compatibility improvements.

## Author

**Medha Mishra**

B.Tech – Information Technology

Operating Systems Mini-Project

## License

This project is developed for academic and educational purposes.
