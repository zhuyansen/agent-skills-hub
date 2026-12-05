import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { I18nProvider } from "./i18n/I18nContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Home } from "./pages/Home";
// Not lazy, so it and the list it shares with SkillDetailPage ship in the main bundle. As a lazy
// page it needed two more chunks; on 2026-10-31 Google's live test failed to fetch one of them
// (SubSkillList, "other error") and judged the page a soft 404. SkillDetailPage had the same
// extra chunk on all its pages.
import { SubSkillPage } from "./pages/SubSkillPage";
import { CompareBar } from "./components/CompareBar";
import { prerenderedShell } from "./lib/prerenderedMeta";
import { isSsrShell } from "./lib/ssrShell.mjs";

const SkillDetailPage = lazy(() =>
  import("./pages/SkillDetailPage").then((m) => ({
    default: m.SkillDetailPage,
  })),
);
const CategoryPage = lazy(() =>
  import("./pages/CategoryPage").then((m) => ({ default: m.CategoryPage })),
);
const ComparePage = lazy(() =>
  import("./pages/ComparePage").then((m) => ({ default: m.ComparePage })),
);
const AnalyzerPage = lazy(() =>
  import("./pages/AnalyzerPage").then((m) => ({ default: m.AnalyzerPage })),
);
const OrgAuditPage = lazy(() =>
  import("./pages/OrgAuditPage").then((m) => ({ default: m.OrgAuditPage })),
);
const VerifyEmailPage = lazy(() =>
  import("./pages/VerifyEmailPage").then((m) => ({
    default: m.VerifyEmailPage,
  })),
);
const VerifiedCreatorApplicationPage = lazy(() =>
  import("./pages/VerifiedCreatorApplicationPage").then((m) => ({
    default: m.VerifiedCreatorApplicationPage,
  })),
);
const SubmitPage = lazy(() =>
  import("./pages/SubmitPage").then((m) => ({ default: m.SubmitPage })),
);
const AuthorPage = lazy(() =>
  import("./pages/AuthorPage").then((m) => ({ default: m.AuthorPage })),
);
const BookIndexPage = lazy(() =>
  import("./pages/BookIndexPage").then((m) => ({ default: m.BookIndexPage })),
);
const BookChapterPage = lazy(() =>
  import("./pages/BookChapterPage").then((m) => ({
    default: m.BookChapterPage,
  })),
);
const AdminLayout = lazy(() =>
  import("./pages/admin/AdminLayout").then((m) => ({ default: m.AdminLayout })),
);
const EnterprisePage = lazy(() =>
  import("./pages/EnterprisePage").then((m) => ({
    default: m.EnterprisePage,
  })),
);
const FavoritesPage = lazy(() =>
  import("./pages/FavoritesPage").then((m) => ({ default: m.FavoritesPage })),
);
const HowWeGradePage = lazy(() =>
  import("./pages/HowWeGradePage").then((m) => ({ default: m.HowWeGradePage })),
);
const DirectoriesPage = lazy(() =>
  import("./pages/DirectoriesPage").then((m) => ({ default: m.DirectoriesPage })),
);
const ProPage = lazy(() => import("./pages/ProPage"));
const ProSuccessPage = lazy(() => import("./pages/ProSuccessPage"));
const ProBoardPage = lazy(() => import("./pages/ProBoardPage"));
const CiGatePage = lazy(() =>
  import("./pages/CiGatePage").then((m) => ({ default: m.CiGatePage })),
);

const PAGE_FALLBACK = (
  <div className="flex items-center justify-center min-h-[60vh]">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
  </div>
);

/**
 * What is on screen while a route's code loads. On a direct load of a pre-rendered page that
 * is the page's own static content, exactly as the browser already shows it, so nothing
 * blinks (lib/ssrShell.mjs); anywhere else it is a spinner.
 */
function RouteFallback() {
  const shell = prerenderedShell();
  if (isSsrShell(shell)) return <div dangerouslySetInnerHTML={{ __html: shell }} />;
  return PAGE_FALLBACK;
}

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider>
          <I18nProvider>
            <BrowserRouter>
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/" element={<Home />} />
                  {/* The home page's Chinese twin (scripts/generate-home-zh.mjs). */}
                  <Route path="/zh" element={<Home />} />
                  <Route path="/zh/" element={<Home />} />
                  <Route path="/skill/:id" element={<SkillDetailPage />} />
                  <Route
                    path="/skill/:owner/:repo"
                    element={<SkillDetailPage />}
                  />
                  <Route
                    path="/skill/:owner/:repo/:sub"
                    element={<SubSkillPage />}
                  />
                  <Route path="/category/:slug" element={<CategoryPage />} />
                  <Route path="/compare" element={<ComparePage />} />
                  <Route path="/analyzer" element={<AnalyzerPage />} />
                  <Route path="/analyzer/" element={<AnalyzerPage />} />
                  <Route path="/how-we-grade" element={<HowWeGradePage />} />
                  <Route path="/how-we-grade/" element={<HowWeGradePage />} />
                  <Route
                    path="/agent-skills-directories"
                    element={<DirectoriesPage />}
                  />
                  <Route
                    path="/agent-skills-directories/"
                    element={<DirectoriesPage />}
                  />
                  <Route path="/org-audit" element={<OrgAuditPage />} />
                  <Route path="/org-audit/" element={<OrgAuditPage />} />
                  <Route path="/ci-gate" element={<CiGatePage />} />
                  <Route path="/ci-gate/" element={<CiGatePage />} />
                  <Route path="/verify-email" element={<VerifyEmailPage />} />
                  <Route
                    path="/verified-creator"
                    element={<Navigate to="/enterprise/" replace />}
                  />
                  <Route
                    path="/verified-creator/"
                    element={<Navigate to="/enterprise/" replace />}
                  />
                  <Route
                    path="/verified-creator/apply"
                    element={<VerifiedCreatorApplicationPage />}
                  />
                  <Route
                    path="/verified-creator/apply/"
                    element={<VerifiedCreatorApplicationPage />}
                  />
                  <Route path="/pro/success" element={<ProSuccessPage />} />
                  <Route path="/pro/success/" element={<ProSuccessPage />} />
                  <Route path="/pro/board" element={<ProBoardPage />} />
                  <Route path="/pro/board/" element={<ProBoardPage />} />
                  <Route path="/pro" element={<ProPage />} />
                  <Route path="/pro/" element={<ProPage />} />
                  <Route path="/submit" element={<SubmitPage />} />
                  <Route path="/submit/" element={<SubmitPage />} />
                  <Route
                    path="/business"
                    element={<Navigate to="/enterprise/" replace />}
                  />
                  <Route
                    path="/business/"
                    element={<Navigate to="/enterprise/" replace />}
                  />
                  <Route path="/author/:username" element={<AuthorPage />} />
                  <Route path="/author/:username/" element={<AuthorPage />} />
                  {/* Organizations get their own namespace; AuthorPage detects
                      the route and renders Organization schema/labels. */}
                  <Route
                    path="/organization/:username"
                    element={<AuthorPage />}
                  />
                  <Route
                    path="/organization/:username/"
                    element={<AuthorPage />}
                  />
                  <Route path="/book" element={<BookIndexPage />} />
                  <Route path="/book/" element={<BookIndexPage />} />
                  <Route path="/book/:slug" element={<BookChapterPage />} />
                  <Route path="/book/:slug/" element={<BookChapterPage />} />
                  <Route path="/admin/*" element={<AdminLayout />} />
                  <Route path="/arena" element={<Navigate to="/" replace />} />
                  <Route path="/arena/" element={<Navigate to="/" replace />} />
                  <Route path="/enterprise" element={<EnterprisePage />} />
                  <Route path="/enterprise/" element={<EnterprisePage />} />
                  <Route path="/favorites" element={<FavoritesPage />} />
                  <Route path="/favorites/" element={<FavoritesPage />} />
                  {/* AI 404 hallucination redirects (edge Worker also sends HTTP 301). */}
                  <Route path="/pricing" element={<Navigate to="/enterprise/" replace />} />
                  <Route path="/pricing/" element={<Navigate to="/enterprise/" replace />} />
                  <Route path="/top" element={<Navigate to="/best/" replace />} />
                  <Route path="/top/" element={<Navigate to="/best/" replace />} />
                  <Route path="/leaderboard" element={<Navigate to="/best/" replace />} />
                  <Route path="/leaderboard/" element={<Navigate to="/best/" replace />} />
                  <Route path="/rankings" element={<Navigate to="/best/" replace />} />
                  <Route path="/rankings/" element={<Navigate to="/best/" replace />} />
                  <Route path="/trending" element={<Navigate to="/daily/" replace />} />
                  <Route path="/trending/" element={<Navigate to="/daily/" replace />} />
                  <Route path="/submit-skill" element={<Navigate to="/submit/" replace />} />
                  <Route path="/submit-skill/" element={<Navigate to="/submit/" replace />} />
                  <Route path="/about-us" element={<Navigate to="/about/" replace />} />
                  <Route path="/about-us/" element={<Navigate to="/about/" replace />} />
                  <Route path="/mcp-servers" element={<Navigate to="/category/mcp-server/" replace />} />
                  <Route path="/mcp-servers/" element={<Navigate to="/category/mcp-server/" replace />} />
                  <Route path="/claude-skills" element={<Navigate to="/category/claude-skill/" replace />} />
                  <Route path="/claude-skills/" element={<Navigate to="/category/claude-skill/" replace />} />
                  <Route path="/codex-skills" element={<Navigate to="/category/codex-skill/" replace />} />
                  <Route path="/codex-skills/" element={<Navigate to="/category/codex-skill/" replace />} />
                  <Route path="/security" element={<Navigate to="/how-we-grade/" replace />} />
                  <Route path="/security/" element={<Navigate to="/how-we-grade/" replace />} />
                  <Route path="/methodology" element={<Navigate to="/how-we-grade/" replace />} />
                  <Route path="/methodology/" element={<Navigate to="/how-we-grade/" replace />} />
                  <Route path="/docs" element={<Navigate to="/how-we-grade/" replace />} />
                  <Route path="/docs/" element={<Navigate to="/how-we-grade/" replace />} />
                  <Route path="/directories" element={<Navigate to="/agent-skills-directories/" replace />} />
                  <Route path="/directories/" element={<Navigate to="/agent-skills-directories/" replace />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
              <CompareBar />
            </BrowserRouter>
          </I18nProvider>
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
