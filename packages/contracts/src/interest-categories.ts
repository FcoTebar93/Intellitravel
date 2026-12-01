import type { PlaceCategory } from "./place.js";

const interestCategoryHints: Array<{
  pattern: RegExp;
  category: PlaceCategory;
}> = [
  { pattern: /museo|museum|arte|galer/i, category: "museum" },
  { pattern: /restaur|comida|gastronom|tapas|food/i, category: "restaurant" },
  {
    pattern: /fiesta|noche|bar|pub|nocturn|party|nightlife/i,
    category: "nightlife",
  },
  { pattern: /parque|jard[ií]n|park/i, category: "park" },
  {
    pattern: /templo|iglesia|santuari|shrine|temple|buddh|shinto/i,
    category: "temple",
  },
  { pattern: /mirador|viewpoint|vistas/i, category: "viewpoint" },
];

export function categoriesFromInterests(interests: string[]): PlaceCategory[] {
  const categories: PlaceCategory[] = [];
  for (const interest of interests) {
    for (const hint of interestCategoryHints) {
      if (!hint.pattern.test(interest)) {
        continue;
      }
      if (!categories.includes(hint.category)) {
        categories.push(hint.category);
      }
    }
  }
  return categories;
}
