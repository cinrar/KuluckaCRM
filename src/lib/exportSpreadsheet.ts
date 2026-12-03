import * as XLSX from "xlsx";

export type SpreadsheetCell = string | number | boolean | null | undefined;

export const downloadWorkbook = (
  fileName: string,
  sheets: Array<{ name: string; rows: SpreadsheetCell[][] }>,
) => {
  const workbook = XLSX.utils.book_new();

  for (const sheet of sheets) {
    const safeRows = sheet.rows.map((row) => row.map((cell) => (cell == null ? "" : cell)));
    const worksheet = XLSX.utils.aoa_to_sheet(safeRows);
    const colCount = safeRows.reduce((max, row) => Math.max(max, row.length), 0);
    worksheet["!cols"] = Array.from({ length: colCount }, (_, index) => {
      const maxLength = safeRows.reduce((max, row) => {
        const value = row[index];
        const length = String(value ?? "").length;
        return Math.max(max, length);
      }, 8);
      return { wch: Math.min(42, Math.max(10, maxLength + 2)) };
    });
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31) || "Sayfa");
  }

  const normalizedName = fileName.toLowerCase().endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
  XLSX.writeFile(workbook, normalizedName);
};

const csvEscape = (cell: SpreadsheetCell) => {
  const text = cell == null ? "" : String(cell);
  if (/[;"\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
};

export const downloadCsv = (fileName: string, rows: SpreadsheetCell[][]) => {
  const body = rows.map((row) => row.map(csvEscape).join(";")).join("\r\n");
  const blob = new Blob([`\uFEFF${body}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const normalizedName = fileName.toLowerCase().endsWith(".csv") ? fileName : `${fileName}.csv`;
  link.href = url;
  link.download = normalizedName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const buildSimpleTableHtml = (input: {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: string[][];
}) => {
  const escape = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const headerHtml = input.headers.map((header) => `<th>${escape(header)}</th>`).join("");
  const bodyHtml = input.rows
    .map(
      (row) =>
        `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escape(input.title)}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1a33; margin: 28px; }
    h1 { margin: 0 0 6px; font-size: 22px; color: #28287a; }
    p { margin: 0 0 18px; color: #4f567e; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #d9dbe9; padding: 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; color: #334155; }
  </style>
</head>
<body>
  <h1>${escape(input.title)}</h1>
  ${input.subtitle ? `<p>${escape(input.subtitle)}</p>` : ""}
  <table>
    <thead><tr>${headerHtml}</tr></thead>
    <tbody>${bodyHtml || `<tr><td colspan="${input.headers.length}">Kayıt yok</td></tr>`}</tbody>
  </table>
</body>
</html>`;
};
