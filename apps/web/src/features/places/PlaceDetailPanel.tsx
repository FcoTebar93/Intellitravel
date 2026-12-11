import type { Place } from "@intellitravel/contracts";
import {
  categoryLabel,
  httpLink,
  truncateExtract,
  visibleTags,
} from "./place-selection.js";
import { usePlaceDetails } from "./use-place-details.js";

export function PlaceDetailPanel({
  place,
  asking,
  onAsk,
  onClose,
}: {
  place: Place;
  asking: boolean;
  onAsk: () => void;
  onClose: () => void;
}) {
  const details = usePlaceDetails(place.id);
  // Los datos completos del backend sustituyen a la instantánea del mapa.
  const shown: Place = details.data ?? place;
  const enrichment = details.data?.enrichment ?? null;
  const officialSite = details.data?.officialSite ?? null;
  const websitePage = details.data?.websitePage ?? null;
  const image = enrichment?.image ?? null;
  const imageHref = httpLink(image?.url);
  const tags = visibleTags(shown.tags);
  const links = [
    {
      label: "Wikipedia",
      href: httpLink(enrichment?.sourceUrl ?? shown.wikipediaUrl),
    },
    {
      label: "Exposiciones (oficial)",
      href: httpLink(officialSite?.sourceUrl),
    },
    {
      label: "Sitio web",
      href: httpLink(websitePage?.sourceUrl ?? shown.website),
    },
    { label: "OpenStreetMap", href: httpLink(shown.sourceUrl) },
  ].filter(
    (link): link is { label: string; href: string } => link.href !== null,
  );

  return (
    <article
      className="max-h-[55vh] overflow-auto rounded-2xl bg-white/95 p-4 shadow-lg"
      aria-label={`Detalle de ${place.name}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium tracking-wide text-amber-700 uppercase">
            {categoryLabel(shown.category)}
          </p>
          <h2 className="mt-1 text-lg font-semibold">{shown.name}</h2>
        </div>
        <button
          type="button"
          className="rounded-full px-2 py-1 text-sm text-stone-600 hover:bg-stone-100"
          onClick={onClose}
        >
          Cerrar
        </button>
      </div>

      {shown.address ? (
        <p className="mt-2 text-sm leading-6 text-stone-700">{shown.address}</p>
      ) : (
        <p className="mt-2 text-sm leading-6 text-stone-500">
          Sin dirección disponible.
        </p>
      )}

      {imageHref ? (
        <figure className="mt-3">
          <img
            src={imageHref}
            alt=""
            width={image?.width ?? undefined}
            height={image?.height ?? undefined}
            className="max-h-48 w-full rounded-xl object-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
          {image?.attribution ? (
            <figcaption className="mt-1 text-xs text-stone-500">
              {image.attribution}
            </figcaption>
          ) : null}
        </figure>
      ) : null}

      {tags.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1" aria-label="Etiquetas">
          {tags.map((tag) => (
            <li
              key={tag}
              className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700"
            >
              {tag}
            </li>
          ))}
        </ul>
      ) : null}

      {details.isPending ? (
        <p className="mt-2 text-sm text-stone-600" role="status">
          Cargando detalles…
        </p>
      ) : null}
      {details.isError ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          No se han podido cargar más detalles de este lugar.
        </p>
      ) : null}
      {enrichment?.extract ? (
        <div className="mt-2 text-sm leading-6 text-stone-700">
          <p>{truncateExtract(enrichment.extract)}</p>
          <p className="text-xs text-stone-500">
            Fuente: {enrichment.sourceLabel}
          </p>
        </div>
      ) : null}
      {officialSite?.extract ? (
        <div className="mt-2 text-sm leading-6 text-stone-700">
          <p>{truncateExtract(officialSite.extract)}</p>
          <p className="text-xs text-stone-500">
            Fuente: {officialSite.sourceLabel}
            {officialSite.fetchedAt
              ? ` · consultado ${new Date(officialSite.fetchedAt).toLocaleString("es")}`
              : ""}
          </p>
        </div>
      ) : null}
      {websitePage?.extract ? (
        <div className="mt-2 text-sm leading-6 text-stone-700">
          <p>{truncateExtract(websitePage.extract)}</p>
          <p className="text-xs text-stone-500">
            Fuente: {websitePage.sourceLabel}
            {websitePage.fetchedAt
              ? ` · consultado ${new Date(websitePage.fetchedAt).toLocaleString("es")}`
              : ""}
          </p>
        </div>
      ) : null}
      {details.isSuccess &&
      !enrichment?.extract &&
      !officialSite?.extract &&
      !websitePage?.extract ? (
        <p className="mt-2 text-sm text-stone-500">
          No hay un resumen adicional para este lugar.
        </p>
      ) : null}

      {links.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-3 text-sm">
          {links.map((link) => (
            <li key={link.label}>
              <a
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className="text-teal-800 underline underline-offset-2"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      <button
        type="button"
        className="mt-3 rounded-full bg-teal-700 px-4 py-2 text-sm text-white disabled:opacity-50"
        disabled={asking}
        onClick={onAsk}
      >
        Preguntar al asistente
      </button>
    </article>
  );
}
