"use client";
import { useRef, type ComponentProps, type Ref } from "react";
import { useParallax } from "@/features/marketing/event-pages/uxathon-2027/hooks/useParallax";
import { useRipple } from "@/features/marketing/event-pages/uxathon-2027/hooks/useRipple";
import { useHeroSky } from "@/features/marketing/event-pages/uxathon-2027/hooks/useHeroSky";
import { Photo } from "./Photo";
import type { PhotoName } from "@/features/marketing/event-pages/uxathon-2027/lib/images";

type LayerProps = {
  photo: PhotoName;
  alt: string;
  position?: string;
  sizes?: string;
  priority?: boolean;
  /** parallax factor (prototype's data-par) */
  parallax?: number;
  className?: string;
  /** taps on the card ripple this photo like water */
  ripple?: boolean;
  driftClouds?: boolean;
};

/** A photo layer that drifts with scroll inside its card. */
export function PhotoLayer({ photo, alt, position, sizes, priority, parallax, className, ripple = false, driftClouds = false }: LayerProps) {
  const ref = useRef<HTMLDivElement>(null);
  useParallax(ref, parallax);
  const sky = useHeroSky(ref, driftClouds);
  useRipple(ref, ripple, undefined, sky);
  return (
    <div className={className} ref={ref}>
      <Photo name={photo} alt={alt} position={position} sizes={sizes} priority={priority} />
    </div>
  );
}

type CardProps = Omit<ComponentProps<"section">, "ref"> & {
  as?: "section" | "div";
  ref?: Ref<HTMLElement>;
  photo: Omit<LayerProps, "className">;
};

/** The rounded photo card (16px): a parallax photo under its content. */
export function PhotoCard({ as: Tag = "section", className, photo, children, ref, ...rest }: CardProps) {
  return (
    <Tag className={`card ${className ?? ""}`.trim()} ref={ref as Ref<HTMLDivElement>} {...rest}>
      <PhotoLayer className="ph" {...photo} />
      {children}
    </Tag>
  );
}
