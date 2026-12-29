import {
  createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider,
} from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { AdminRoute } from "./components/AdminRoute";
import { Navbar } from "./components/Navbar";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AdminPage } from "./pages/AdminPage";
import { CollectionPage } from "./pages/CollectionPage";
import { LibraryPage } from "./pages/LibraryPage";
import { HomePage } from "./pages/HomePage";
import { LeaderboardPage } from "./pages/LeaderboardPage";
import { JoinRoom, LiveRoomPage } from "./pages/LiveRoomPage";
import { PlayPage } from "./pages/PlayPage";
import { QuizEditorRoute, QuizLibrary } from "./pages/QuizzesPage";
import { PracticePage, ReportPage, ReportsPage } from "./pages/ResultsPage";

function AppLayout() {
  return (
    <div className="app-shell">
      <Navbar />
      <Outlet />
    </div>
  );
}

function CrashPage() {
  return (
    <main className="entry-stage">
      <div className="entry-join" role="alert">
        <h1>That broke.</h1>
        <p>This page hit an unexpected problem. Reload it to pick up where you were.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload the page</button>
        <a className="text-link" href="/">Go to the home page</a>
      </div>
    </main>
  );
}

const router = createBrowserRouter(createRoutesFromElements(
  <Route errorElement={<CrashPage />}>
    <Route path="/" element={<HomePage />} />
    <Route path="/login" element={<HomePage />} />
    <Route path="/join" element={<JoinRoom />} />
    <Route path="/rooms/:code" element={<LiveRoomPage host={false} />} />
    <Route path="/practice/:code" element={<PracticePage />} />
    <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
      <Route path="/quizzes" element={<QuizLibrary />} />
      <Route path="/quizzes/:id" element={<QuizEditorRoute />} />
      <Route path="/host/:code" element={<LiveRoomPage host />} />
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/reports/:code" element={<ReportPage />} />
      <Route path="/play" element={<PlayPage />} />
      <Route path="/discover" element={<LibraryPage />} />
      <Route path="/sparks" element={<CollectionPage />} />
      <Route path="/leaderboard" element={<LeaderboardPage />} />
      <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Route>
));

export function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}

export default App;
