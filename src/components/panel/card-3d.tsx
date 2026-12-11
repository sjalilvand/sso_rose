"use client";

import React, { useRef, useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
} from "framer-motion";
import { cn } from "@/lib/utils";

interface Interactive3DCardProps {
  children: React.ReactNode;
  className?: string;
  glowColor?: string;
  maxTilt?: number;
}

export function Interactive3DCard({
  children,
  className,
  glowColor = "var(--glow-primary)",
  maxTilt = 9,
}: Interactive3DCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [burst, setBurst] = useState<{ x: number; y: number; id: number } | null>(null);

  const mouseX = useMotionValue(0.5);
  const mouseY = useMotionValue(0.5);
  const spotX = useMotionValue(0);
  const spotY = useMotionValue(0);

  const springConfig = { stiffness: 280, damping: 22, mass: 0.45 };
  const smoothX = useSpring(mouseX, springConfig);
  const smoothY = useSpring(mouseY, springConfig);

  const rotateX = useTransform(smoothY, [0, 1], [maxTilt, -maxTilt]);
  const rotateY = useTransform(smoothX, [0, 1], [-maxTilt, maxTilt]);

  const spotlight = useMotionTemplate`radial-gradient(340px circle at ${spotX}px ${spotY}px, ${glowColor}, transparent 75%)`;
  const rimHighlight = useMotionTemplate`radial-gradient(240px circle at ${spotX}px ${spotY}px, rgba(255,255,255,0.45), transparent 70%)`;

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    spotX.set(x);
    spotY.set(y);
    mouseX.set(x / rect.width);
    mouseY.set(y / rect.height);
  }

  function handleMouseLeave() {
    mouseX.set(0.5);
    mouseY.set(0.5);
  }

  function handleMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setBurst({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      id: Date.now(),
    });
  }

  return (
    <div style={{ perspective: 1200 }} className="h-full">
      <motion.div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onMouseDown={handleMouseDown}
        style={{
          rotateX,
          rotateY,
          transformStyle: "preserve-3d",
        }}
        whileHover={{ y: -6, scale: 1.018 }}
        whileTap={{ scale: 0.99 }}
        transition={{ type: "spring", stiffness: 320, damping: 24 }}
        className={cn(
          "group relative h-full rounded-2xl border border-border/75 bg-card/90 backdrop-blur-md shadow-[0_8px_24px_-6px_rgba(0,0,0,0.08)] hover:shadow-[0_22px_45px_-12px_var(--glow-primary)] transition-shadow duration-300 flash-sweep",
          className
        )}
      >
        <motion.div
          className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-0"
          style={{ background: spotlight }}
        />
        <motion.div
          className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 group-hover:opacity-35 transition-opacity duration-300 z-0 mix-blend-overlay"
          style={{ background: rimHighlight }}
        />
        {burst && (
          <motion.span
            key={burst.id}
            initial={{ opacity: 0.85, scale: 0 }}
            animate={{ opacity: 0, scale: 2.6 }}
            transition={{ duration: 0.65, ease: "easeOut" }}
            onAnimationComplete={() => setBurst(null)}
            style={{ left: burst.x - 60, top: burst.y - 60 }}
            className="pointer-events-none absolute size-30 rounded-full bg-radial from-white/75 via-primary/35 to-transparent z-20"
          />
        )}
        <div className="relative z-10 h-full" style={{ transform: "translateZ(16px)" }}>
          {children}
        </div>
      </motion.div>
    </div>
  );
}
