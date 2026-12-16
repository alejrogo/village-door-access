import { createRouter } from "@tanstack/react-router";

import { AppErrorComponent } from "@/lib/error-component";

import { routeTree } from "./routeTree.gen";

export const getRouter = () =>
  createRouter({
    defaultErrorComponent: AppErrorComponent,
    defaultStaleTime: 30_000,
    routeTree,
  });
