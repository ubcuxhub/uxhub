"use client";
import { useEffect, useRef, type RefObject } from "react";
import { onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { HERO_SKY_FADE } from "@/features/marketing/event-pages/uxathon-2027/lib/images";
import { cl, ss } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";

/** The DOM layers and the ripple shader sample the same cloud positions in photo coordinates. */
export type HeroSky = {
  plate: HTMLImageElement;
  clouds: HTMLImageElement;
  shift: number;
  nextShift: number;
  blend: number;
};

const CYCLE = 24;
const TRAVEL = 0.096;
const SKY_ASPECT = 2400 / 1375;
const IMAGE_DIR = "/events/uxathon-2027/motion";

export function useHeroSky(layer: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const sky = useRef<HeroSky | null>(null);

  useEffect(() => {
    const host = layer.current;
    if (!enabled || !host || !CSS.supports("width", "1cqh")
      || !CSS.supports("mask-composite", "intersect") || !CSS.supports("mix-blend-mode", "plus-lighter")) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let cleanup: (() => void) | undefined;

    const sync = () => {
      cleanup?.();
      cleanup = undefined;
      if (reduce.matches) return;
      let cancelled = false;
      let visible = true;
      let time = CYCLE / 2;
      let stop: (() => void) | undefined;
      const plate = new Image();
      const clouds = new Image();
      const nextClouds = new Image();
      const stage = document.createElement("div");
      const sceneLayer = document.createElement("div");
      const cloudPair = document.createElement("div");
      stage.className = "hero-sky";
      stage.setAttribute("aria-hidden", "true");
      sceneLayer.className = "hero-sky-scene";
      cloudPair.className = "hero-cloud-pair";
      const { edgeStart, edgeEnd, horizonStart, horizonEnd } = HERO_SKY_FADE;
      sceneLayer.style.setProperty("--edge-start", `${edgeStart * 100}%`);
      sceneLayer.style.setProperty("--edge-end", `${edgeEnd * 100}%`);
      sceneLayer.style.setProperty("--horizon-start", `${horizonStart * 100}%`);
      sceneLayer.style.setProperty("--horizon-end", `${horizonEnd * 100}%`);
      for (const image of [plate, clouds, nextClouds]) image.alt = "";
      clouds.className = nextClouds.className = "clouds";
      const setFrame = () => {
        const scene = sky.current;
        if (!scene) return;
        const progress = time / CYCLE;
        scene.shift = (progress - 0.5) * TRAVEL;
        scene.nextShift = scene.shift - TRAVEL;
        scene.blend = ss(cl((progress - 0.82) / 0.18));
        clouds.style.setProperty("--cloud-shift", `${scene.shift * 100}%`);
        nextClouds.style.setProperty("--cloud-shift", `${scene.nextShift * 100}%`);
        clouds.style.opacity = String(1 - scene.blend);
        nextClouds.style.opacity = String(scene.blend);
      };
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
      });
      observer.observe(host);

      // Cover-cropping a landscape photo on a tall phone still renders it wide.
      const displayWidth = Math.max(host.clientWidth, host.clientHeight * SKY_ASPECT);
      const targetWidth = displayWidth * Math.max(1.25, window.devicePixelRatio);
      const variant = targetWidth > 1440 ? 2400 : 1440;
      plate.src = `${IMAGE_DIR}/sky-plate-${variant}.webp`;
      nextClouds.src = clouds.src = `${IMAGE_DIR}/sky-clouds-${variant}.webp`;
      void Promise.all([plate.decode(), clouds.decode(), nextClouds.decode()]).then(() => {
        if (cancelled) return;
        stage.style.setProperty("--sky-ratio", String(plate.naturalWidth / plate.naturalHeight));
        cloudPair.append(clouds, nextClouds);
        sceneLayer.append(plate, cloudPair);
        stage.append(sceneLayer);
        sky.current = { plate, clouds, shift: 0, nextShift: -TRAVEL, blend: 0 };
        setFrame();
        // Insert below the ripple canvas if the artwork loads during a tap.
        host.insertBefore(stage, host.querySelector(".ripple"));
        stop = onFrame(({ dt }) => {
          if (!visible) return;
          time = (time + dt) % CYCLE;
          setFrame();
        });
      }).catch(() => {
        // The original responsive photograph remains visible if a motion asset fails to load.
      });

      cleanup = () => {
        cancelled = true;
        observer.disconnect();
        stop?.();
        sky.current = null;
        stage.remove();
      };
    };

    sync();
    reduce.addEventListener("change", sync);
    return () => {
      reduce.removeEventListener("change", sync);
      cleanup?.();
    };
  }, [enabled, layer]);

  return sky;
}
