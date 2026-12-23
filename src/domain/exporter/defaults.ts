import type { ExportOptions } from "./types";

export const defaultExecutablePath = "imessage-exporter";

export const defaultExportOptions: ExportOptions = {
  format: "html",
  platform: "macOS",
  outputPath: "~/My messages",
  databasePath: "",
  encryptedBackup: false,
  attachmentRoot: "",
  copyMethod: "full",
  dateRange: "all",
  startDate: "",
  endDate: "",
  conversationFilter: "",
  customName: "",
  csvLayout: "transcriptLines",
  useCallerId: false,
  noLazyImages: false,
  ignoreDiskWarning: false,
  noProgress: true,
};
