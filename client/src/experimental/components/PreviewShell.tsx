import React, { useState } from "react";
import { PreviewHeader } from "./PreviewHeader";
import { PreviewSidebar } from "./PreviewSidebar";
import { PreviewCommandPalette } from "./PreviewCommandPalette";
import { LegalReferenceModal } from "./LegalReferenceModal";
import { TourProvider } from "./tour/TourContext";
import { OnboardingTour } from "./tour/OnboardingTour";
import "@/experimental/styles/preview-theme.css";
import { cn } from "@/lib/utils";
import { Redirect, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";

interface PreviewShellProps {
  children: React.ReactNode;
  className?: string;
  standalone?: boolean;
  hideSidebar?: boolean;
  hideHeader?: boolean;
  noPadding?: boolean;
}

// Pages that don't require authentication
const PUBLIC_PATHS = [
  "/preview/auth", "/preview/login", "/preview/register",
  "/preview/forgot-password", "/preview/reset-password",
  "/preview/pricing", "/preview/faq", "/preview/privacy",
  "/preview/terms", "/preview/refund-policy",
  "/preview/cancellation-return-refund-policy",
  "/preview/contact", "/preview/install-app", "/preview/install",
  "/preview/word-addin-guide",
];

export const PreviewShell: React.FC<PreviewShellProps> = ({
  children,
  className,
  standalone = false,
  hideSidebar = false,
  hideHeader = false,
  noPadding = false,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [referenceOpen, setReferenceOpen] = useState<boolean>(false);
  const [location] = useLocation();
  const { user, isLoading } = useAuth();
  const isPublic = PUBLIC_PATHS.some(path => location === path || location.startsWith(path + "/"));
  if (!standalone && !isPublic) {
    if (isLoading) return <div role="status" aria-label="Checking session" className="fixed inset-x-0 top-0 z-50 h-[3px] bg-primary motion-safe:animate-pulse" />;
    if (!user) return <Redirect to="/preview/auth" />;
  }

  const shouldHideSidebar = standalone || hideSidebar;
  const shouldHideHeader = standalone || hideHeader;
  const shouldRemovePadding = standalone || noPadding;

  return (
    <TourProvider>
      <div className="preview-theme-scope h-screen max-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B131E] text-[#0F172A] dark:text-[#F8FAFC] antialiased selection:bg-[#105B38]/20 dark:selection:bg-[#105B38]/40 selection:text-[#0F172A] dark:selection:text-[#F8FAFC] overflow-hidden">
        {/* 1. Global Sandbox Status Banner */}
        
        {/* 2. Main Workstation Shell Area */}
        <div className="flex-1 flex overflow-hidden relative min-h-0">
          {/* Desktop Sidebar */}
          {!shouldHideSidebar && (
            <div className="hidden md:flex">
              <PreviewSidebar
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
                onOpenReference={() => setReferenceOpen(true)}
              />
            </div>
          )}

          {/* Mobile Sidebar Overlay */}
          {!shouldHideSidebar && mobileSidebarOpen && (
            <div className="fixed inset-0 z-50 flex md:hidden">
              <div
                className="fixed inset-0 bg-black/30 transition-opacity"
                onClick={() => setMobileSidebarOpen(false)}
              />
              <div className="relative z-10 w-64 max-w-[80vw]">
                <PreviewSidebar
                  collapsed={false}
                  onToggleCollapse={() => setMobileSidebarOpen(false)}
                  onOpenReference={() => setReferenceOpen(true)}
                />
              </div>
            </div>
          )}

          {/* Workstation Right Viewport */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[#F8FAFC] dark:bg-[#0B131E]">
            {/* Workstation Header */}
            {!shouldHideHeader && (
              <PreviewHeader
                onToggleSidebar={() => setMobileSidebarOpen((prev) => !prev)}
                onOpenCommandPalette={() => setCommandPaletteOpen(true)}
                onOpenReference={() => setReferenceOpen(true)}
              />
            )}

            {/* Main Page Content */}
            <main
              role="main"
              className={cn(
                "flex-1 min-h-0 flex flex-col",
                shouldRemovePadding ? "p-0 overflow-hidden" : "overflow-y-auto overflow-x-hidden px-4 sm:px-6 md:px-8 py-5",
                className
              )}
            >
              {children}
            </main>
          </div>
        </div>

        {/* 3. Global Command Palette Modal */}
        <PreviewCommandPalette
          isOpen={commandPaletteOpen}
          onOpenChange={setCommandPaletteOpen}
        />

        {/* 4. Legal Reference Shelf (Limitation Act + Courts Directory) */}
        <LegalReferenceModal isOpen={referenceOpen} onClose={() => setReferenceOpen(false)} />

        {/* 5. Onboarding Tour System */}
        <OnboardingTour />
      </div>
    </TourProvider>
  );
};
