import { AnalysisReport } from "@/types";

// Cells that start with these characters are run as formulas by Excel,
// Google Sheets and LibreOffice (CSV / formula injection, OWASP).
const FORMULA_START = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  let cell = value === null || value === undefined ? "" : String(value);
  // Leading spaces do not stop a formula in some spreadsheet apps.
  if (FORMULA_START.test(cell.trimStart())) {
    cell = "'" + cell;
  }
  return `"${cell.replace(/"/g, '""')}"`;
}

export function buildReportCsv(report: AnalysisReport): string {
  const rows: unknown[][] = [
    ["Metric", "Value", "Notes"],
    ["Startup Name", report.ideaInput.name, ""],
    ["One Sentence Idea", report.ideaInput.oneSentenceIdea, ""],
    ["Business Stage", report.ideaInput.stage, ""],
    ["Target Region", report.ideaInput.country, ""],
    ["Target Audience", report.ideaInput.targetAudience, ""],
    ["Overall Idea Score", `${report.overallScore}/100`, "VC Readiness Metric"],
    ["Problem Severity", `${report.problemAnalysis.severityScore}/10`, ""],
    ["TAM (Total Addressable)", report.marketMetrics.tamLabel, report.marketMetrics.currency],
    ["SAM (Serviceable)", report.marketMetrics.samLabel, report.marketMetrics.currency],
    ["SOM (Obtainable)", report.marketMetrics.somLabel, report.marketMetrics.currency],
    ["CAGR Growth Rate", report.marketOpportunity.growthRateCAGR, ""],
    ["Investor Readiness Tier", report.investorReadiness.tier, ""],
    ["Primary Revenue Model", report.revenueModels[0]?.name || "N/A", ""],
    ["Estimated ARPU", report.revenueModels[0]?.estimatedARPU || "N/A", ""],
    ["--- COMPETITORS ---", "", ""],
    ...report.competitors.map((c) => [c.name, c.type, `Pricing: ${c.pricing}`]),
  ];
  return rows.map((row) => row.map(sanitizeCsvCell).join(",")).join("\r\n");
}

export function safeFileName(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return base || "report";
}

export function exportReportToCsv(report: AnalysisReport): void {
  // A Blob keeps characters such as # intact (the old data: URI cut the file off at #).
  const blob = new Blob(["﻿" + buildReportCsv(report)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeFileName(report.ideaInput.name)}-due-diligence.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
