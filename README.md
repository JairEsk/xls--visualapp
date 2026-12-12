# xls--visualapp 📊

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Electron](https://img.shields.io/badge/Electron-191970?style=flat&logo=Electron&logoColor=white)](https://www.electronjs.org/)

Desktop application (Electron) for managing inventory of a stationery/office-supply store, using **Excel (.xlsx) as the database**. It lets you add, search, edit, and delete products, detect duplicates by barcode, and see low-stock alerts — all from a visual UI without touching the Excel file directly.

## ✨ Features

- **Explorer**: search or scan a product to see its price instantly.
- **Inventory**: add, edit, and remove products (name, category, purchase/sale price, stock, sold by box).
- **Barcode autofill**: typing an existing barcode automatically fills the form (name, category, prices, stock, profit) to prevent duplicate products during inventory entry.
- **Restock**: list of low-stock products (≤ 5 units) so you know what needs restocking.
- **Multi-project**: create and switch between several "databases" (independent `.xlsx` files) from the app.
- **Export**: save the current project and copy its Excel workbook to any location you choose. **Import**: the file control is present, but complete data transfer and validation are tracked as a P0 item in the roadmap.
- **Bilingual**: UI available in English and Spanish (ES/EN toggle).

## 🚀 Requirements

- [Node.js](https://nodejs.org/) 18 or higher
- npm

## 🛠️ Installation

```bash
git clone https://github.com/JairEsk/xls--visualapp.git
cd xls--visualapp
npm install
```

## 💻 Usage

```bash
npm start
```

This launches the desktop app (Electron). On the first run, a `data/products.xlsx` file is created automatically and acts as the database.

### Optional Admin Password

Admin access is unrestricted by default. To protect it, open **Admin > Settings > Admin Password (Optional)**, enter and confirm a password (4 to 128 characters), and select **Enable Password**.

- Use **Lock Admin** when finished. Closing or reloading the app also locks access.
- Explorer searches and sales remain available while locked. Inventory changes, price edits, purchase costs, the ledger, and database tools require unlocking Admin.
- Change or remove the password in the same settings section using the current password. Removing it restores unrestricted access.
- Protection applies to all databases in this local app profile. Only a salted password hash is stored in `admin-access.json` inside Electron's user-data directory, not in the Excel files.
- During checkout or an inventory write, the workspace is temporarily disabled until the operation and reload finish. This prevents duplicate sales, stale stock writes, and project changes mid-sale.
- Currency values are rounded to two decimal places per unit before calculating totals, using the same rule in the cashier UI and the main process. Legacy Excel prices with more decimals are displayed and charged using this rule.

This is an app access lock, not Excel encryption or protection against someone with filesystem access. Keep your password somewhere safe. To reset a forgotten password or recover from corrupt security settings, close the app, delete `admin-access.json` from Electron's user-data directory (`%APPDATA%\stationery-manager\` on Windows), and restart. This removes password protection without changing your Excel inventory or sales. If the settings cannot be read at startup, the app shows the full file path in an error dialog and exits.

## 📂 Project structure

```text
├── main.js              # Electron main process (window, IPC, dialogs)
├── preload.js           # Secure bridge between main process and renderer
├── database.js          # Excel read/write ("database" layer)
├── renderer/
│   ├── index.html       # UI (tabs: Explorer, Inventory, Restock, Help)
│   ├── renderer.js      # UI logic, i18n, table, form, autofill
│   └── styles.css       # Styles
├── data/                # Runtime-generated .xlsx files (git-ignored)
└── package.json
```

## 📊 Excel format

If you prefer to prepare an Excel file manually instead of using the app's form, it must have these columns (also shown in the **Help** tab inside the app):

| Column               | Type        | Description                        |
|-----------------------|-------------|--------------------------------------|
| `id`                 | text        | Unique product identifier            |
| `barcode`            | text        | Product barcode (UPC/EAN)            |
| `name`               | text        | Product name                         |
| `category`           | text        | Category                             |
| `purchase_price`     | number      | Unit purchase price                  |
| `sale_price`         | number      | Unit sale price                      |
| `stock`              | number      | Units in inventory                   |
| `sold_by_box`        | true/false  | Whether also sold by box             |
| `box_units`          | number      | Units per box                        |
| `box_purchase_price` | number      | Box purchase price                   |
| `box_sale_price`     | number      | Box sale price                       |

## 🗺️ Roadmap

See [`ROADMAP.md`](ROADMAP.md) for the prioritized reliability, testing, security, packaging, and analytics work planned for future development.

## 📦 Packaging (build)

This project doesn't yet include packaging configuration (e.g. `electron-builder`). To generate an installer, consider adding a tool such as [electron-builder](https://www.electron.build/) or [electron-forge](https://www.electronforge.io/).

## 🤝 Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change. 

## 📄 License

MIT
