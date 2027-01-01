import React, { useState, useMemo, useRef, useCallback, useEffect, useId } from "react";
import {
  Network,
  ListTree,
  ExternalLink,
  ShieldAlert,
  ArrowRight,
  ArrowLeft,
  Search,
  Filter,
  Layers,
  ChevronRight,
  Info,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Check,
  BookOpen,
  Sparkles,
  Gavel,
  Download,
  Move,
  Loader2,
  FileText,
} from "lucide-react";
import { createPortal } from "react-dom";
import { getCitationTreatment, getPrecedentTarget } from "@/experimental/lib/judgmentApiClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { PrecedentCitationItem } from "./OverruledAlertBanner";
import { generateAndDownloadCourtPdf } from "@/experimental/lib/judgmentPdfGenerator";
import type { CitingCasesPage } from '@shared/citing-cases';
import { useCitingCases } from '../../lib/useCitingCases';
import { CitationReading } from './CitationReading';

interface PrecedentGraphProps {
  currentCitation: string;
  currentJudgmentId?: string;
  currentTitle: string;
  identityVerified?: boolean;
  citationsMade: PrecedentCitationItem[];
  citationsReceived: PrecedentCitationItem[];
  initialCitingPage?: CitingCasesPage;
  onSelectJudgment?: (judgmentId: string) => void;
}

export const PrecedentGraph: React.FC<PrecedentGraphProps> = ({
  currentCitation,
  currentJudgmentId,
  currentTitle,
  identityVerified,
  citationsMade,
  citationsReceived: initialCitationsReceived,
  initialCitingPage,
  onSelectJudgment,
}) => {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"graph" | "list">("graph");
  const [selectedFilter, setSelectedFilter] = useState<string>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const graphRef = useRef<HTMLDivElement>(null);
  const arrowId = useId().replace(/:/g, "");
  const [selectedNode, setSelectedNode] = useState<PrecedentCitationItem | null>(null);
  const [graphSearchQuery, setGraphSearchQuery] = useState<string>("");
  const citing = useCitingCases(currentJudgmentId, initialCitingPage, initialCitationsReceived, graphSearchQuery, selectedFilter);
  const citationsReceived = citing.items;
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [copiedNodeId, setCopiedNodeId] = useState<string | null>(null);
  const [isDownloadingCurrentPdf, setIsDownloadingCurrentPdf] = useState<boolean>(false);
  const [downloadingNodeId, setDownloadingNodeId] = useState<string | null>(null);

  const handleDownloadCurrentCourtPdf = async () => {
    if (isDownloadingCurrentPdf) return;
    setIsDownloadingCurrentPdf(true);
    toast({
      title: "Generating Judgment PDF...",
      description: `Preparing judgment PDF for "${currentCitation}".`,
    });
    try {
      const result = await generateAndDownloadCourtPdf({
        citation: currentCitation,
        title: currentTitle,
      });
      toast({
        title: result.openedOriginal ? "Original PDF opened" : "Text PDF downloaded",
        description: result.openedOriginal ? "Read or save the original file in the PDF viewer." : `Saved "${result.filename}" successfully.`,
      });
    } catch (err: any) {
      console.error("Failed to generate Judgment PDF:", err);
      toast({
        title: "Download Failed",
        description: err?.message || "Could not generate Judgment PDF.",
        variant: "destructive",
      });
    } finally {
      setIsDownloadingCurrentPdf(false);
    }
  };

  const handleDownloadNodePdf = async (node: PrecedentCitationItem) => {
    const citation = node.linkedCitation || node.citationText;
    if (!citation || downloadingNodeId) return;
    setDownloadingNodeId(String(node.id));
    toast({
      title: "Generating Precedent PDF...",
      description: `Preparing judgment PDF for authority "${citation}".`,
    });
    try {
      const result = await generateAndDownloadCourtPdf({
        citation,
        title: node.linkedTitle || `Precedent Authority (${citation})`,
        court: node.court || "Pakistani Court",
      });
      toast({
        title: result.openedOriginal ? "Original PDF opened" : "Text PDF downloaded",
        description: result.openedOriginal ? "Read or save the original file in the PDF viewer." : `Saved "${result.filename}" successfully.`,
      });
    } catch (err: any) {
      console.error("Failed to generate Judgment PDF:", err);
      toast({
        title: "Download Failed",
        description: err?.message || "Could not generate Judgment PDF for this precedent.",
        variant: "destructive",
      });
    } finally {
      setDownloadingNodeId(null);
    }
  };

  const treatmentBadge = (type: string) => {
    const label = String(type || "referred_to").toLowerCase().replace(/[_-]+/g, " ").trim().replace(/\b\w/g, (letter) => letter.toUpperCase());
    switch (getCitationTreatment(type)) {
      case "relied_upon":
        return {
          label,
          color: "#105B38",
          bg: "bg-emerald-50 dark:bg-emerald-500/10 text-[#105B38] border-emerald-200 dark:border-emerald-500/20",
          nodeColor: "#105B38",
        };
      case "distinguished":
        return {
          label,
          color: "#D97706",
          bg: "bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-400 border-amber-200 dark:border-amber-500/20",
          nodeColor: "#D97706",
        };
      case "overruled":
        return {
          label,
          color: "#DC2626",
          bg: "bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/20",
          nodeColor: "#DC2626",
        };
      case "referred_to":
      default:
        return {
          label,
          color: "#2563EB",
          bg: "bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-500/20",
          nodeColor: "#2563EB",
        };
    }
  };

  const handleOpenJudgment = useCallback((item?: PrecedentCitationItem | null) => {
    const target = getPrecedentTarget(item);
    if (target) onSelectJudgment?.(target);
  }, [onSelectJudgment]);

  const handleNodeClick = (item: PrecedentCitationItem, key: string, event: React.SyntheticEvent) => {
    event.stopPropagation();
    if (selectedKey === key) handleOpenJudgment(item);
    else { setSelectedNode(item); setSelectedKey(key); }
  };

  useEffect(() => {
    setSelectedNode(null); setSelectedKey(null);
    setSelectedFilter("all"); setGraphSearchQuery("");
    setZoomLevel(1); setPanOffset({ x: 0, y: 0 }); setIsFullscreen(false);
  }, [currentCitation, currentJudgmentId]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setIsFullscreen(false); };
    window.addEventListener("keydown", onKeyDown);
    graphRef.current?.querySelector<HTMLButtonElement>('[title="Exit Fullscreen"]')?.focus();
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen]);

  const filteredMade = useMemo(() => {
    return citationsMade.filter((c) => {
      const matchFilter = selectedFilter === "all" || getCitationTreatment(c.citationType) === selectedFilter;
      const matchSearch =
        !graphSearchQuery.trim() ||
        (c.linkedCitation || c.citationText || "").toLowerCase().includes(graphSearchQuery.trim().toLowerCase()) ||
        (c.linkedTitle || "").toLowerCase().includes(graphSearchQuery.trim().toLowerCase());
      return matchFilter && matchSearch;
    });
  }, [citationsMade, selectedFilter, graphSearchQuery]);

  const filteredReceived = useMemo(() => {
    return citationsReceived.filter((c) => {
      const matchFilter = selectedFilter === "all" || getCitationTreatment(c.citationType) === selectedFilter;
      const matchSearch =
        !graphSearchQuery.trim() ||
        (c.linkedCitation || c.citationText || "").toLowerCase().includes(graphSearchQuery.trim().toLowerCase()) ||
        (c.linkedTitle || "").toLowerCase().includes(graphSearchQuery.trim().toLowerCase());
      return matchFilter && matchSearch;
    });
  }, [citationsReceived, selectedFilter, graphSearchQuery]);

  const totalCitations = citationsMade.length + (citing.page?.totalVerified ?? citationsReceived.length);
  const graphReceived = filteredReceived.slice(0, 25);

  useEffect(() => {
    if (!selectedKey) return;
    const visible = filteredMade.find((item) => `made:${item.id}:${getPrecedentTarget(item)}` === selectedKey)
      || filteredReceived.find((item) => `received:${item.id}:${getPrecedentTarget(item)}` === selectedKey);
    setSelectedNode(visible || null);
    if (!visible) setSelectedKey(null);
  }, [filteredMade, filteredReceived, selectedKey]);

  const handleCopyCitation = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNodeId(id);
      setTimeout(() => setCopiedNodeId(null), 2000);
      toast({ title: "Citation Copied", description: `"${text}" copied to clipboard.` });
    } catch {
      toast({ title: "Copy Failed", description: "Clipboard access was denied. Select and copy the citation directly.", variant: "destructive" });
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('[data-graph-node]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    dragStartRef.current = { x: event.clientX - panOffset.x, y: event.clientY - panOffset.y };
  };
  const handlePointerMove = (event: React.PointerEvent) => {
    if (isDragging) setPanOffset({ x: event.clientX - dragStartRef.current.x, y: event.clientY - dragStartRef.current.y });
  };

  const handleResetView = () => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
    setSelectedNode(null);
    setSelectedKey(null);
  };

  // Export Citation Tree Summary
  const handleExportSummary = () => {
    const lines: string[] = [
      `================================================================`,
      `AL WAKEELO PRECEDENT CITATION GRAPH SUMMARY REPORT`,
      `================================================================`,
      `Anchor Precedent: ${currentCitation}`,
      `Title: ${currentTitle}`,
      `Generated: ${new Date().toLocaleString("en-PK")}`,
      `Citation links: ${totalCitations}; citing cases loaded: ${citationsReceived.length}`,
      ``,
      `--- OUTBOUND AUTHORITIES (CITED BY THIS BENCH: ${citationsMade.length}) ---`,
    ];

    if (citationsMade.length === 0) {
      lines.push(`(No outbound precedent citations recorded)`);
    } else {
      citationsMade.forEach((c, idx) => {
        lines.push(
          `[${idx + 1}] ${c.linkedCitation || c.citationText} | Treatment: ${String(c.citationType || "referred_to").toUpperCase()} | Title: ${c.linkedTitle || "N/A"}`
        );
        if (c.contextExcerpt) {
          lines.push(`    Excerpt: "${c.contextExcerpt}"`);
        }
      });
    }

    lines.push(``);
    lines.push(`--- INBOUND CITING PRECEDENTS (CITED IN SUBSEQUENT CASE LAW: ${citationsReceived.length}) ---`);

    if (citationsReceived.length === 0) {
      lines.push(`(No subsequent citing judgments recorded)`);
    } else {
      citationsReceived.forEach((c, idx) => {
        lines.push(
          `[${idx + 1}] ${c.linkedCitation || c.citationText} | Treatment: ${String(c.citationType || "referred_to").toUpperCase()} | Title: ${c.linkedTitle || "N/A"}`
        );
        if (c.contextExcerpt) {
          lines.push(`    Excerpt: "${c.contextExcerpt}"`);
        }
      });
    }

    lines.push(``);
    lines.push(`================================================================`);
    lines.push(`Exported from Al Wakeelo Legal Research Workstation (www.alwakeelo.com)`);

    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentCitation.replace(/[^a-zA-Z0-9]/g, "_")}_Citation_Graph_Summary.txt`;
    a.click();
    URL.revokeObjectURL(url);

    toast({
      title: "Graph Summary Exported",
      description: "Citation network tree downloaded successfully.",
    });
  };

  const content = (
    <div
      ref={graphRef}
      role="region"
      aria-label={`Precedent graph for ${currentCitation}`}
      className={cn(
        "rounded-2xl border border-[#E2E8F0] dark:border-[#1E2D44] bg-white dark:bg-[#131E2E] p-5 sm:p-6 shadow-xs space-y-4 transition-all",
        isFullscreen && "fixed inset-4 z-50 overflow-y-auto bg-white dark:bg-[#131E2E] shadow-2xl border-[#CBD5E1]"
      )}
    >
      {/* Header with Switcher & Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-[#1E2D44] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-[#105B38] shadow-xs">
            <Network className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2">
              <span>Precedent Citation Network</span>
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-[#105B38] border border-emerald-200 dark:border-emerald-500/20">
                {totalCitations} Links
              </span>
            </h3>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569]">
              Interactive bi-directional precedent authority & judicial treatment graph
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Treatment Filter Pill Buttons */}
          <div className="flex flex-wrap items-center gap-1 bg-[#F8FAFC] dark:bg-[#0B131E] p-1 rounded-xl border border-[#E2E8F0] dark:border-[#1E2D44] text-xs">
            <button
              type="button"
              onClick={() => setSelectedFilter("all")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-[11px] font-bold",
                selectedFilter === "all"
                  ? "bg-white dark:bg-[#131E2E] text-[#105B38] shadow-xs"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC]"
              )}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter("relied_upon")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-[11px] font-bold",
                selectedFilter === "relied_upon"
                  ? "bg-emerald-50 dark:bg-emerald-500/10 text-[#105B38] border border-emerald-200 dark:border-emerald-500/20"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#105B38]"
              )}
            >
              Relied Upon
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter("distinguished")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-[11px] font-bold",
                selectedFilter === "distinguished"
                  ? "bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-400 border border-amber-200 dark:border-amber-500/20"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-amber-800 dark:text-amber-400"
              )}
            >
              Distinguished
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter("overruled")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-[11px] font-bold",
                selectedFilter === "overruled"
                  ? "bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/20"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-rose-700 dark:text-rose-400"
              )}
            >
              Negative
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter("referred_to")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-[11px] font-bold",
                selectedFilter === "referred_to"
                  ? "bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-500/20"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-blue-700 dark:text-blue-400"
              )}
            >
              Referred
            </button>
          </div>

          {/* View Mode Switcher */}
          <div className="flex items-center gap-1 bg-[#F8FAFC] dark:bg-[#0B131E] p-1 rounded-xl border border-[#E2E8F0] dark:border-[#1E2D44]">
            <button
              type="button"
              onClick={() => setActiveTab("graph")}
              className={cn(
                "p-1.5 rounded-lg text-xs transition-colors",
                activeTab === "graph"
                  ? "bg-white dark:bg-[#131E2E] text-[#105B38] font-bold shadow-xs"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC]"
              )}
              title="Interactive Visual Network Graph"
            >
              <Network className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("list")}
              className={cn(
                "p-1.5 rounded-lg text-xs transition-colors",
                activeTab === "list"
                  ? "bg-white dark:bg-[#131E2E] text-[#105B38] font-bold shadow-xs"
                  : "text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC]"
              )}
              title="Precedent List Matrix"
            >
              <ListTree className="w-4 h-4" />
            </button>
          </div>

          {/* Download Official Judgment PDF for Anchor Precedent */}
          <button
            type="button"
            onClick={handleDownloadCurrentCourtPdf}
            disabled={isDownloadingCurrentPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#105B38] hover:bg-[#0D4A2E] text-white text-xs font-bold transition-all shadow-xs disabled:opacity-50"
            title="Download Judgment PDF for this judgment"
          >
            {isDownloadingCurrentPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Judgment PDF</span>
          </button>

          {/* Export Citation Tree (.txt) */}
          <button
            type="button"
            onClick={handleExportSummary}
            className="p-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B131E] hover:bg-[#F1F5F9] dark:bg-[#1E2D44] border border-[#E2E8F0] dark:border-[#1E2D44] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC] transition-colors"
            title="Export Citation Network Tree Summary (.txt)"
          >
            <FileText className="w-4 h-4" />
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="p-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B131E] hover:bg-[#F1F5F9] dark:bg-[#1E2D44] border border-[#E2E8F0] dark:border-[#1E2D44] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC] transition-colors"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Graph"}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {(totalCitations > 0 || !!graphSearchQuery.trim()) && (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] dark:text-[#475569] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={graphSearchQuery}
                maxLength={200}
                onChange={(e) => setGraphSearchQuery(e.target.value)}
                placeholder="Filter graph nodes by citation/title..."
                className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B131E] border border-[#E2E8F0] dark:border-[#1E2D44] text-xs text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8] dark:text-[#475569] focus:outline-none focus:border-[#105B38]"
              />
            </div>
      )}
      {totalCitations > 0 && filteredMade.length + filteredReceived.length === 0 && (
        <p role="status" className="text-xs text-slate-500">No citation links match the current filters.</p>
      )}

      <div className="space-y-2 text-xs" aria-label="Verified citing cases">
        {citing.loading && <p role="status">Loading verified citing cases…</p>}
        {citing.page && <p>{citing.page.totalVerified.toLocaleString()} verified citing cases · {citationsReceived.length.toLocaleString()} shown{(graphSearchQuery.trim() || selectedFilter !== 'all') ? ` · ${citing.page.totalMatching.toLocaleString()} match the filters` : ''}</p>}
        {citing.error && <p role="alert">{citing.error} <button type="button" className="underline" onClick={citing.refresh}>Refresh citing cases</button></p>}
        {citing.page?.nextOffset != null && <button type="button" disabled={citing.loading} className="rounded border px-3 py-2 disabled:opacity-50" onClick={() => { setActiveTab('list'); void citing.loadMore(); }}>Load more citing cases</button>}
        {citing.page && citing.page.totalVerified === 0 && !citing.loading && <p>{citing.page.reason === 'identity_unverified' ? 'Citing cases cannot be shown until this judgment’s identity is verified.' : citing.page.reason === 'no_verified_cases' ? 'References are recorded, but no citing cases currently pass source verification.' : 'No citing cases are recorded for this judgment yet.'}</p>}
        {(citing.page?.totalMatching || 0) > 25 && activeTab === 'graph' && <p>The graph shows up to 25 matching citing cases. Use the list to see more.</p>}
      </div>
      <p className="text-xs text-muted-foreground">Coverage is partial. Review the citing passage before relying on a treatment label.</p>

      {totalCitations === 0 && !citing.loading && !citing.error ? (
        <div className="py-12 text-center space-y-2 text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] bg-[#F8FAFC] dark:bg-[#0B131E] rounded-2xl border border-[#E2E8F0] dark:border-[#1E2D44] p-6">
          <Layers className="w-8 h-8 mx-auto text-[#CBD5E1]" />
          <p className="text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC]">{graphSearchQuery.trim() || selectedFilter !== 'all' ? 'No citation links match the current filters.' : identityVerified === false ? "Citation links are unavailable while judgment identity is unconfirmed." : citing.page?.reason === 'no_verified_cases' ? 'Stored references need source verification.' : "No links found in the current citation index."}</p>
        </div>
      ) : activeTab === "graph" ? (
        /* Visual Interactive Graph */
        <div className="space-y-3">
          {/* Zoom and Search Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">


            <div className="flex items-center gap-1.5 bg-[#F8FAFC] dark:bg-[#0B131E] p-1 rounded-xl border border-[#E2E8F0] dark:border-[#1E2D44] text-xs">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                className="p-1 rounded-md text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC] hover:bg-white dark:bg-[#131E2E]"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-mono font-bold text-[#0F172A] dark:text-[#F8FAFC] px-1">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
                className="p-1 rounded-md text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC] hover:bg-white dark:bg-[#131E2E]"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className="p-1 rounded-md text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC] hover:bg-white dark:bg-[#131E2E] border-l border-[#E2E8F0] dark:border-[#1E2D44] ml-0.5 pl-1.5"
                title="Reset Zoom & Pan"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            data-testid="precedent-graph-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={() => setIsDragging(false)}
            onPointerCancel={() => setIsDragging(false)}
            onLostPointerCapture={() => setIsDragging(false)}
            className={cn(
              "relative w-full rounded-2xl bg-[#F8FAFC] dark:bg-[#0B131E] border border-[#E2E8F0] dark:border-[#1E2D44] overflow-auto p-4 transition-all select-none touch-none cursor-grab active:cursor-grabbing",
              isFullscreen ? "h-[calc(100vh-220px)]" : "h-80 sm:h-96"
            )}
          >
            {/* Grid Pattern Background */}
            <div
              className="absolute inset-0 opacity-20 pointer-events-none"
              style={{
                backgroundImage: `radial-gradient(circle at 1px 1px, #94a3b8 1px, transparent 0)`,
                backgroundSize: "24px 24px",
              }}
            />

            {/* SVG Network Graph Visualization */}
            {(() => {
              const maxNodes = Math.max(5, filteredMade.length, graphReceived.length);
              const svgHeight = Math.max(360, maxNodes * 56 + 100);
              const centerY = svgHeight / 2;
              return (
            <svg
              className="block max-w-none"
              width="800"
              height={svgHeight}
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomLevel})`,
                transformOrigin: "center center",
              }}
              viewBox={`0 0 800 ${svgHeight}`}
            >
              <defs>
                <marker id={arrowId} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto-start-reverse">
                  <path d="M 0 0 L 7 3.5 L 0 7 Z" fill="context-stroke" />
                </marker>
              </defs>
              {/* Center Anchor Node: Current Judgment */}
              <g transform={`translate(400, ${centerY})`}>
                <title>{currentCitation} — {currentTitle}</title>
                <circle
                  r="48"
                  fill="#105B38"
                  stroke="#FFFFFF"
                  strokeWidth="3"
                  className="filter drop-shadow-md"
                />
                <text
                  textAnchor="middle"
                  y="-6"
                  fill="#FFFFFF"
                  fontSize="10.5"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {currentCitation?.slice(0, 16) || "CURRENT"}
                </text>
                <text
                  textAnchor="middle"
                  y="12"
                  fill="#D1FAE5"
                  fontSize="8"
                  fontWeight="bold"
                  fontFamily="sans-serif"
                >
                  Anchor Precedent
                </text>
              </g>

              {/* Left Column: Outbound Citations Made */}
              <g>
                <text
                  x="140"
                  y="30"
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="11"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  ← CITED PRECEDENTS ({filteredMade.length})
                </text>
                {filteredMade.map((item, idx) => {
                  const y = (centerY - (filteredMade.length * 56) / 2) + 28 + idx * 56;
                  const x = 140;
                  const badge = treatmentBadge(item.citationType);
                  const key = `made:${item.id}:${getPrecedentTarget(item)}`;
                  const isSelected = selectedKey === key;
                  return (
                    <g
                      key={`made-svg-${item.id}`}
                      className="cursor-pointer group"
                      data-graph-node="true"
                      role="button"
                      tabIndex={0}
                      aria-label={`${item.linkedCitation || item.citationText}, ${badge.label}`}
                      aria-pressed={isSelected}
                      onClick={(e) => handleNodeClick(item, key, e)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleNodeClick(item, key, e); } }}
                    >
                      <title>{item.linkedCitation || item.citationText} — {item.linkedTitle || badge.label}</title>
                      {/* Connection Line */}
                      <path
                        d={`M 352 ${centerY} C 260 ${centerY}, 240 ${y}, ${x + 65} ${y}`}
                        fill="none"
                        stroke={badge.nodeColor}
                        strokeWidth={isSelected ? "2.5" : "1.5"}
                        markerEnd={`url(#${arrowId})`}
                        strokeDasharray={getCitationTreatment(item.citationType) === "overruled" ? "4,4" : "none"}
                        opacity={isSelected ? "1" : "0.7"}
                      />
                      {/* Node Box */}
                      <rect
                        x={x - 70}
                        y={y - 20}
                        width="140"
                        height="40"
                        rx="10"
                        fill="#FFFFFF"
                        stroke={isSelected ? "#105B38" : badge.nodeColor}
                        strokeWidth={isSelected ? "2.5" : "1.5"}
                        className="transition-all filter drop-shadow-xs group-hover:fill-emerald-50/40"
                      />
                      <text
                        x={x}
                        y={y - 4}
                        textAnchor="middle"
                        fill="#0F172A"
                        fontSize="9.5"
                        fontWeight="bold"
                        fontFamily="monospace"
                      >
                        {(item.linkedCitation || item.citationText || "").slice(0, 18)}
                      </text>
                      <text
                        x={x}
                        y={y + 12}
                        textAnchor="middle"
                        fill={badge.nodeColor}
                        fontSize="8"
                        fontWeight="bold"
                        fontFamily="sans-serif"
                      >
                        {isSelected ? `${badge.label.toUpperCase()} · OPEN ↗` : badge.label.toUpperCase()}
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* Right Column: Inbound Citing Cases */}
              <g>
                <text
                  x="660"
                  y="30"
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="11"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  CITED IN ({graphReceived.length}) →
                </text>
                {graphReceived.map((item, idx) => {
                  const y = (centerY - (graphReceived.length * 56) / 2) + 28 + idx * 56;
                  const x = 660;
                  const badge = treatmentBadge(item.citationType);
                  const key = `received:${item.id}:${getPrecedentTarget(item)}`;
                  const isSelected = selectedKey === key;
                  return (
                    <g
                      key={`received-svg-${item.id}`}
                      className="cursor-pointer group"
                      data-graph-node="true"
                      role="button"
                      tabIndex={0}
                      aria-label={`${item.linkedCitation || item.citationText}, ${badge.label}`}
                      aria-pressed={isSelected}
                      onClick={(e) => handleNodeClick(item, key, e)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleNodeClick(item, key, e); } }}
                    >
                      <title>{item.linkedCitation || item.citationText} — {item.linkedTitle || badge.label}</title>
                      {/* Connection Line */}
                      <path
                        d={`M ${x - 65} ${y} C 560 ${y}, 540 ${centerY}, 448 ${centerY}`}
                        fill="none"
                        stroke={badge.nodeColor}
                        strokeWidth={isSelected ? "2.5" : "1.5"}
                        markerEnd={`url(#${arrowId})`}
                        strokeDasharray={getCitationTreatment(item.citationType) === "overruled" ? "4,4" : "none"}
                        opacity={isSelected ? "1" : "0.7"}
                      />
                      {/* Node Box */}
                      <rect
                        x={x - 70}
                        y={y - 20}
                        width="140"
                        height="40"
                        rx="10"
                        fill="#FFFFFF"
                        stroke={isSelected ? "#105B38" : badge.nodeColor}
                        strokeWidth={isSelected ? "2.5" : "1.5"}
                        className="transition-all filter drop-shadow-xs group-hover:fill-emerald-50/40"
                      />
                      <text
                        x={x}
                        y={y - 4}
                        textAnchor="middle"
                        fill="#0F172A"
                        fontSize="9.5"
                        fontWeight="bold"
                        fontFamily="monospace"
                      >
                        {(item.linkedCitation || item.citationText || "").slice(0, 18)}
                      </text>
                      <text
                        x={x}
                        y={y + 12}
                        textAnchor="middle"
                        fill={badge.nodeColor}
                        fontSize="8"
                        fontWeight="bold"
                        fontFamily="sans-serif"
                      >
                        {isSelected ? `${badge.label.toUpperCase()} · OPEN ↗` : badge.label.toUpperCase()}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
              );
            })()}

            {/* Quick Helper Label */}
            <div className="absolute bottom-3 left-4 flex items-center gap-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] bg-white dark:bg-[#131E2E]/90 backdrop-blur-xs px-3 py-1 rounded-xl border border-[#E2E8F0] dark:border-[#1E2D44] shadow-xs pointer-events-none">
              <Info className="w-3.5 h-3.5 text-[#105B38]" />
              <span>Click or press Enter to select · Activate again to open · Drag canvas to pan</span>
            </div>
          </div>

          {/* Selected Node Details Flyout */}
          {selectedNode && (
            <div className="p-4 rounded-2xl bg-white dark:bg-[#131E2E] border border-[#E2E8F0] dark:border-[#1E2D44] shadow-xs space-y-3 animate-in fade-in slide-in-from-top-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                    {selectedNode.linkedCitation || selectedNode.citationText}
                  </span>
                  <span
                    className={cn(
                      "text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full border",
                      treatmentBadge(selectedNode.citationType).bg
                    )}
                  >
                    {treatmentBadge(selectedNode.citationType).label}
                  </span>
                  {selectedNode.court && (
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] font-medium">
                      · {selectedNode.court}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyCitation(
                        String(selectedNode.id),
                        selectedNode.linkedCitation || selectedNode.citationText
                      )
                    }
                    className="p-1.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B131E] hover:bg-[#F1F5F9] dark:bg-[#1E2D44] border border-[#E2E8F0] dark:border-[#1E2D44] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] hover:text-[#0F172A] dark:text-[#F8FAFC] text-xs transition-colors cursor-pointer"
                    title="Copy Citation"
                  >
                    {copiedNodeId === String(selectedNode.id) ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Judgment PDF Download for Selected Precedent Node */}
                  <button
                    type="button"
                    onClick={() => handleDownloadNodePdf(selectedNode)}
                    disabled={downloadingNodeId === String(selectedNode.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 text-[#105B38] border border-emerald-200 dark:border-emerald-500/20 shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                    title="Download Judgment PDF for this precedent authority"
                  >
                    {downloadingNodeId === String(selectedNode.id) ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>Judgment PDF</span>
                  </button>

                  {/* Open Judgment in Reader */}
                  {onSelectJudgment && getPrecedentTarget(selectedNode) && (
                    <button
                      type="button"
                      onClick={() => handleOpenJudgment(selectedNode)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-xl bg-[#105B38] hover:bg-[#0D4A2E] text-white shadow-xs transition-all cursor-pointer"
                      title="Open full judgment in workstation reader"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Open Judgment</span>
                    </button>
                  )}
                </div>
              </div>

              <CitationReading judgmentId={currentJudgmentId} linkId={Number(selectedNode.id)} />
              {selectedNode.linkedTitle && (
                <p className="text-xs text-[#0F172A] dark:text-[#F8FAFC] font-bold">{selectedNode.linkedTitle}</p>
              )}

              {selectedNode.contextExcerpt && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-foreground">Passage from the citing judgment</p>
                  <blockquote className="rounded-xl border border-border bg-muted/40 p-3 text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                    {selectedNode.contextExcerpt}
                  </blockquote>
                  {(citationsReceived.includes(selectedNode) ? selectedNode.linkedJudgmentId : currentJudgmentId) && (
                    <button type="button" className="text-xs font-medium underline" onClick={() => {
                      const sourceId = citationsReceived.includes(selectedNode) ? selectedNode.linkedJudgmentId : currentJudgmentId;
                      if (sourceId) onSelectJudgment?.(String(sourceId));
                    }}>
                      Open citing judgment
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Structured List Matrix View */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Citations Made */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] px-1">
                <span>Cites ({filteredMade.length})</span>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar">
                {filteredMade.length === 0 ? (
                  <p className="text-xs text-[#94A3B8] dark:text-[#475569] p-3 bg-[#F8FAFC] dark:bg-[#0B131E] rounded-xl border border-[#E2E8F0] dark:border-[#1E2D44]">{citationsMade.length ? "No outbound citations match the filters." : "No outbound citations recorded."}</p>
                ) : (
                  filteredMade.map((item) => (
                    <div
                      key={`list-made-${item.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedNode(item);
                        setSelectedKey(`out-${item.id}`);
                        setActiveTab("graph");
                      }}
                      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); handleOpenJudgment(item); } }}
                      className="p-3.5 rounded-xl bg-white dark:bg-[#131E2E] border border-[#E2E8F0] dark:border-[#1E2D44] hover:border-[#105B38] hover:shadow-xs transition-all cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                          {item.linkedCitation || item.citationText}
                        </span>
                        <span
                          className={cn(
                            "text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border",
                            treatmentBadge(item.citationType).bg
                          )}
                        >
                          {treatmentBadge(item.citationType).label}
                        </span>
                      </div>
                      {item.linkedTitle && (
                        <p className="text-[11px] text-[#475569] font-medium line-clamp-1">{item.linkedTitle}</p>
                      )}
                      {item.contextExcerpt && (
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] italic line-clamp-2">&quot;{item.contextExcerpt}&quot;</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Citations Received */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] px-1">
                <span>Cited by ({citing.page?.totalMatching ?? filteredReceived.length})</span>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar">
                {filteredReceived.length === 0 ? (
                  <p className="text-xs text-[#94A3B8] dark:text-[#475569] p-3 bg-[#F8FAFC] dark:bg-[#0B131E] rounded-xl border border-[#E2E8F0] dark:border-[#1E2D44]">{citationsReceived.length ? "No inbound citations match the filters." : "No subsequent citing cases recorded."}</p>
                ) : (
                  filteredReceived.map((item) => (
                    <div
                      key={`list-received-${item.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedNode(item);
                        setSelectedKey(`in-${item.id}`);
                        setActiveTab("graph");
                      }}
                      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); handleOpenJudgment(item); } }}
                      className="p-3.5 rounded-xl bg-white dark:bg-[#131E2E] border border-[#E2E8F0] dark:border-[#1E2D44] hover:border-[#105B38] hover:shadow-xs transition-all cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                          {item.linkedCitation || item.citationText}
                        </span>
                        <span
                          className={cn(
                            "text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border",
                            treatmentBadge(item.citationType).bg
                          )}
                        >
                          {treatmentBadge(item.citationType).label}
                        </span>
                      </div>
                      {item.linkedTitle && (
                        <p className="text-[11px] text-[#475569] font-medium line-clamp-1">{item.linkedTitle}</p>
                      )}
                      {item.contextExcerpt && (
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] dark:text-[#475569] italic line-clamp-2">&quot;{item.contextExcerpt}&quot;</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
  return isFullscreen ? createPortal(content, document.body) : content;
};
