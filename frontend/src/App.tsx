import { ReportsPage, ReportPage, PracticePage } from "./pages/ResultsPage";
import { JoinRoom, LiveRoomPage } from "./pages/LiveRoomPage";
import { QuizLibrary, QuizEditorRoute } from "./pages/QuizzesPage";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { AdminRoute } from "./components/AdminRoute";
import { CacheProvider } from "./components/CacheContext";
import { Navbar } from "./components/Navbar";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AdminPage } from "./pages/AdminPage";
import { LeaderboardPage } from "./pages/LeaderboardPage";
import { HomePage } from "./pages/HomePage";
import { PlayPage } from "./pages/PlayPage";

function AppLayout() {
  return (
    <div className="app-shell">
      <Navbar />
      <Outlet />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <CacheProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/practice/:code" element={<PracticePage />} />
            <Route path="/join" element={<JoinRoom />} />
            <Route path="/rooms/:code" element={<LiveRoomPage host={false} />} />
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<HomePage />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/reports/:code" element={<ReportPage />} />
              <Route path="/host/:code" element={<LiveRoomPage host />} />
              <Route path="/quizzes" element={<QuizLibrary />} />
              <Route path="/quizzes/:id" element={<QuizEditorRoute />} />
              <Route path="/play" element={<PlayPage />} />
              <Route path="/leaderboard" element={<LeaderboardPage />} />
              <Route
                path="/admin"
                element={
                  <AdminRoute>
                    <AdminPage />
                  </AdminRoute>
                }
              />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </CacheProvider>
    </AuthProvider>
  );
}

export default App;
