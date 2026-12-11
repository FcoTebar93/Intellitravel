import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { mapConfigSchema } from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { MapController } from "./map.controller.js";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";

describe("map HTTP", () => {
  it("returns the configured style URL", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MapController],
      providers: [
        {
          provide: APP_ENV,
          useValue: {
            mapStyleUrl: "https://example.com/style.json",
            GOOGLE_MAPS_API_KEY: "",
          },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      const response = await request(app.getHttpServer() as Server).get(
        "/api/v1/map/config",
      );
      expect(response.status).toBe(HttpStatus.OK);
      expect(mapConfigSchema.parse(response.body)).toMatchObject({
        styleUrl: "https://example.com/style.json",
        styles: [
          {
            id: "traditional",
            label: "Tradicional",
            styleUrl: "https://example.com/style.json",
            pitch: 0,
            bearing: 0,
            buildings3d: false,
            terrain: false,
            renderer: "maplibre",
          },
        ],
      });
    } finally {
      await app.close();
    }
  });

  it("exposes MapTiler view presets when MAP_STYLE_URL is MapTiler", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MapController],
      providers: [
        {
          provide: APP_ENV,
          useValue: {
            mapStyleUrl:
              "https://api.maptiler.com/maps/streets-v4-pastel/style.json?key=abc",
            GOOGLE_MAPS_API_KEY: "",
          },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      const response = await request(app.getHttpServer() as Server).get(
        "/api/v1/map/config",
      );
      expect(response.status).toBe(HttpStatus.OK);
      const body = mapConfigSchema.parse(response.body);
      expect(body.styles.map((s) => s.id)).toEqual([
        "traditional",
        "topographic",
        "three_d",
      ]);
      expect(body.styles.find((s) => s.id === "three_d")?.pitch).toBe(55);
    } finally {
      await app.close();
    }
  });

  it("adds photorealistic when GOOGLE_MAPS_API_KEY is set", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MapController],
      providers: [
        {
          provide: APP_ENV,
          useValue: {
            mapStyleUrl: "https://example.com/style.json",
            GOOGLE_MAPS_API_KEY: "gmap-key",
          },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      const response = await request(app.getHttpServer() as Server).get(
        "/api/v1/map/config",
      );
      const body = mapConfigSchema.parse(response.body);
      expect(body.styles.map((s) => s.id)).toContain("photorealistic");
      expect(
        body.styles.find((s) => s.id === "photorealistic")?.renderer,
      ).toBe("cesium_photorealistic");
    } finally {
      await app.close();
    }
  });
});
