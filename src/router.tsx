import { createRouter, Link } from "@tanstack/react-router";

import { AppErrorComponent } from "@/lib/error-component";

import { routeTree } from "./routeTree.gen";

const AppNotFoundComponent = () => (
  <main className="stagger-in flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
    <h1 className="font-display text-2xl font-medium tracking-tight">
      Página no encontrada
    </h1>
    <p className="max-w-md text-sm text-muted-foreground">
      La ruta que buscas no existe. Puedes volver al registro de visitas o
      consultar la información del servicio.
    </p>
    <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-sm font-medium">
      <Link className="underline underline-offset-4" to="/">
        Volver al código
      </Link>
      <Link className="underline underline-offset-4" to="/about">
        Acerca de
      </Link>
    </div>
  </main>
);

export const getRouter = () =>
  createRouter({
    defaultErrorComponent: AppErrorComponent,
    defaultNotFoundComponent: AppNotFoundComponent,
    defaultStaleTime: 30_000,
    routeTree,
  });
