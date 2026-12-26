export const workspacePageImports = {
  "/preview/dashboard": () => import("./pages/PreviewDashboard"),
  "/preview/chat": () => import("./pages/PreviewChat"),
  "/preview/drafting": () => import("./pages/PreviewDrafting"),
  "/preview/judgments": () => import("./pages/PreviewJudgments"),
  "/preview/diary": () => import("./pages/PreviewDailyDiary"),
  "/preview/knowledge-vault": () => import("./pages/PreviewKnowledgeVault"),
  "/preview/bookmarks": () => import("./pages/PreviewBookmarks"),
  "/preview/history": () => import("./pages/PreviewHistory"),
  "/preview/organization": () => import("./pages/PreviewOrganization"),
  "/preview/statutes": () => import("./pages/PreviewStatutes"),
  "/preview/judges": () => import("./pages/PreviewJudges"),
  "/preview/most-cited": () => import("./pages/PreviewMostCited"),
  "/preview/case-files": () => import("./pages/PreviewCaseFiles"),
  "/preview/document-analyzer": () => import("./pages/PreviewDocumentAnalyzer"),
  "/preview/settings": () => import("./pages/PreviewSettings"),
  "/preview/contracts": () => import("./pages/PreviewContractDrafting"),
};

export function preloadWorkspacePage(path: string) {
  if (Object.hasOwn(workspacePageImports, path)) {
    void workspacePageImports[path as keyof typeof workspacePageImports]().catch(() => {});
  }
}
