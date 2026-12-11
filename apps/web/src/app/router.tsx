import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DEMO_TRIP_ID } from "@intellitravel/contracts";
import { LandingPage } from "../features/landing/LandingPage.js";
import { TripsListPage } from "../features/trips/TripsListPage.js";
import { WorkspacePage } from "../features/workspace/WorkspacePage.js";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/demo"
          element={<Navigate to={`/trips/${DEMO_TRIP_ID}`} replace />}
        />
        <Route path="/trips" element={<TripsListPage />} />
        <Route path="/trips/new" element={<WorkspacePage />} />
        <Route path="/trips/:tripId" element={<WorkspacePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
