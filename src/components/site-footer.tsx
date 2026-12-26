import { Link } from "@tanstack/react-router";
import { GitBranch, Heart } from "lucide-react";

const DESIGNER_HREF = "https://www.differentgrowth.com";
const REPO_HREF = "https://github.com/differentgrowth/village-door-access";

export const SiteFooter = () => (
  <footer className="mt-auto flex flex-col items-center gap-1 pt-12 text-xs text-muted-foreground">
    <nav
      aria-label="Información del servicio"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1"
    >
      <Link
        className="inline-flex min-h-11 items-center rounded-md px-1.5 transition-colors hover:text-fg"
        to="/about"
      >
        Acerca de
      </Link>
      <Link
        className="inline-flex min-h-11 items-center rounded-md px-1.5 transition-colors hover:text-fg"
        to="/contact"
      >
        Contacto
      </Link>
      <Link
        className="inline-flex min-h-11 items-center rounded-md px-1.5 transition-colors hover:text-fg"
        to="/privacy"
      >
        Privacidad
      </Link>
    </nav>
    <div className="flex items-center justify-center gap-1">
      <a
        className="inline-flex min-h-11 items-center gap-1 rounded-md px-1.5 transition-colors hover:text-fg"
        href={DESIGNER_HREF}
        rel="noreferrer"
        target="_blank"
      >
        designed by Different Growth with
        <Heart aria-hidden="true" className="size-3.5 fill-current" />
      </a>
      <a
        aria-label="Repositorio en GitHub"
        className="inline-flex size-11 items-center justify-center rounded-md transition-colors hover:text-fg"
        href={REPO_HREF}
        rel="noreferrer"
        target="_blank"
      >
        <GitBranch aria-hidden="true" className="size-4" />
      </a>
    </div>
  </footer>
);
