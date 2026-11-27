import { Outlet } from "@tanstack/react-router";
import { CollectDrawer } from "../components/CollectDrawer";
import { MailDialog } from "../components/MailDialog";
import { Toaster } from "../components/Toaster";
import { Topbar } from "../components/Topbar";

export function RootLayout() {
  return (
    <>
      <Topbar />
      <main id="workbench">
        <Outlet />
      </main>
      <CollectDrawer />
      <MailDialog />
      <Toaster />
    </>
  );
}
