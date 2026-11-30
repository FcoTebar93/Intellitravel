import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { WorkspacePage } from "../features/workspace/WorkspacePage.js";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<WorkspacePage />}>
          <Route index element={null} />
          <Route path="trips/new" element={<Navigate to="/" replace />} />
          <Route path="trips/:tripId" element={null} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
