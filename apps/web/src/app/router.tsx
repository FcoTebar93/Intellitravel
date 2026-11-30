import { BrowserRouter, Route, Routes } from "react-router";
import { CreateTripPage } from "../features/trips/CreateTripPage.js";
import { TripDetailPage } from "../features/trips/TripDetailPage.js";
import { HomePage } from "./HomePage.js";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/trips/new" element={<CreateTripPage />} />
        <Route path="/trips/:tripId" element={<TripDetailPage />} />
      </Routes>
    </BrowserRouter>
  );
}
