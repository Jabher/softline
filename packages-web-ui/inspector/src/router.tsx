import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import {
  parseDocsSearch,
  parseRootSearch,
  type RootSearch,
} from "./search-params";
import { DealLayout } from "./routes/DealLayout";
import { DocsTab } from "./routes/DocsTab";
import { IndexRoute } from "./routes/IndexRoute";
import { KpTab } from "./routes/KpTab";
import { PositionsTab } from "./routes/PositionsTab";
import { RootLayout } from "./routes/RootLayout";
import { SearchEmpty } from "./routes/SearchEmpty";
import { SearchLayout } from "./routes/SearchLayout";

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: parseRootSearch,
  component: RootLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: IndexRoute,
});

const searchesIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/searches",
  component: IndexRoute,
});

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/searches/$runId",
  component: SearchLayout,
});

const searchEmptyRoute = createRoute({
  getParentRoute: () => searchRoute,
  path: "/",
  component: SearchEmpty,
});

const dealRoute = createRoute({
  getParentRoute: () => searchRoute,
  path: "/deals/$jobId",
  component: DealLayout,
});

const dealIndexRoute = createRoute({
  getParentRoute: () => dealRoute,
  path: "/",
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/searches/$runId/deals/$jobId/kp",
      params,
      search: search as RootSearch,
      replace: true,
    });
  },
});

const kpRoute = createRoute({
  getParentRoute: () => dealRoute,
  path: "/kp",
  component: KpTab,
});

const positionsRoute = createRoute({
  getParentRoute: () => dealRoute,
  path: "/positions",
  component: PositionsTab,
});

const docsRoute = createRoute({
  getParentRoute: () => dealRoute,
  path: "/docs",
  validateSearch: parseDocsSearch,
  component: DocsTab,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  searchesIndexRoute,
  searchRoute.addChildren([
    searchEmptyRoute,
    dealRoute.addChildren([
      dealIndexRoute,
      kpRoute,
      positionsRoute,
      docsRoute,
    ]),
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
