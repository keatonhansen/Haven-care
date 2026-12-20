import type { ReactNode } from "react";
import { motion } from "motion/react";

const DEFAULT_HERO = "https://images.unsplash.com/photo-1724128189151-4b06bfcedf1a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1600";
const EASE = [0.22, 1, 0.36, 1] as const;

/** Branded frame for the public pages anyone can open without signing in. */
export default function PublicShell({ title, image = DEFAULT_HERO, children }: { title: string; image?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <div className="relative h-56 sm:h-72 overflow-hidden">
        <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/40 to-background" />
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="relative mx-auto flex h-full max-w-2xl flex-col justify-end px-5 pb-14"
        >
          <p className="font-serif text-sm tracking-[0.2em] uppercase text-white/85">The Abbington</p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-white text-balance">{title}</h1>
        </motion.div>
      </div>
      <motion.main
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.15, ease: EASE }}
        className="relative mx-auto -mt-10 max-w-2xl px-4 pb-16"
      >
        {children}
      </motion.main>
      <footer className="pb-8 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} The Abbington Senior Living</footer>
    </div>
  );
}
