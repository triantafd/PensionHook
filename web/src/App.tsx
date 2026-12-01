import { darkTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from "react-router-dom";
import { WagmiProvider } from "wagmi";

import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { UnitProvider } from "./lib/money";
import { wagmiConfig } from "./lib/wagmi";
import { Fund } from "./pages/Fund";
import { Home } from "./pages/Home";
import { Join } from "./pages/Join";
import { Pension } from "./pages/Pension";
import { Soon } from "./pages/Soon";
import { Swap } from "./pages/Swap";

const queryClient = new QueryClient();

function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
      <ScrollRestoration />
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/join", element: <Join /> },
      { path: "/swap", element: <Swap /> },
      { path: "/pension", element: <Pension /> },
      { path: "/fund", element: <Fund /> },
      { path: "*", element: <Soon title="Not found" /> },
    ],
  },
]);

export default function App() {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          theme={darkTheme({ accentColor: "#FF4FA0", accentColorForeground: "#100C24", borderRadius: "large", fontStack: "system" })}
        >
          <UnitProvider>
            <RouterProvider router={router} />
          </UnitProvider>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
