# LedgerCore — React Native (Android, iOS & Windows)

Cross-platform native mobile and desktop companion codebase sharing the exact double-entry accounting engine, RBAC roles, and Firestore security rules as the LedgerCore web workspace.

## Prerequisites
- **Node.js >= 18**
- **Android**: Android Studio, JDK 17, Android SDK 34+
- **Windows**: Windows 10/11, Visual Studio 2022 with **Desktop development with C++** and **Universal Windows Platform (UWP) / WinUI 3** workloads (`react-native-windows-init`)

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Initialize Windows native solution (first time on a Windows PC)
npx react-native-windows-init --overwrite --language cpp

# 3. Copy Firebase configuration files into the native projects
#    - Android: android/app/google-services.json
#    - iOS:     ios/GoogleService-Info.plist
#    - Windows: Configure firebaseConfig in src/services/firebaseConfig.ts

# 4. Run on target platform
npm run android
npm run windows
```

## Architecture Highlights
- **Adaptive Navigation**: Left navigation rail on Windows / tablets (`width >= 768px`), bottom tab bar on Android / phones (`width < 768px`).
- **Offline-First SQLite**: Uses `@op-engineering/op-sqlite` with full relational tables (`products`, `stock_adjustments`, `contacts`, `documents`, `document_lines`, `payments`, `accounts`, `journal_entries`, `journal_lines`, `sync_outbox`, `sync_conflicts`).
- **Conflict-Safe Numbering**: Allocates device-scoped provisional invoice IDs offline (`OFF-INV-DEVxxxx-0001`) and reconciles atomically via Firestore counter transactions on reconnect.
- **Native Exports & WhatsApp Sharing**: Generates A4 PDFs via `react-native-html-to-pdf`, Excel `.xlsx` workbooks via `xlsx` + `react-native-fs`, native printing via `react-native-print`, and direct WhatsApp PDF sharing via `react-native-share`.
- **Security**: Google Sign-In (`@react-native-google-signin/google-signin`) wired to Firebase Auth with the exact `Admin`, `Accountant`, `Salesperson`, and `Viewer` permissions enforced by `firestore.rules`.

## Run Accounting Engine Unit Tests
```bash
npm run test:engine
```
