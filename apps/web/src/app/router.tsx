import { BrowserRouter, Route, Routes } from "react-router";
import { HomePage } from "./HomePage.js";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
      </Routes>
    </BrowserRouter>
  );
}
