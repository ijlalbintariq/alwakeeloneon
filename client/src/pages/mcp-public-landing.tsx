import { useState } from "react";
import { useDocumentHead } from "@/hooks/use-document-head";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardHeader, CardContent, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  Key, 
  Terminal, 
  Cpu, 
  Copy, 
  Check, 
  ExternalLink, 
  Compass, 
  BookOpen, 
  ArrowRight,
  Sparkles,
  UserPlus
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { MCP_CHATGPT_APP_URL, MCP_INFO_URL, MCP_PUBLIC_TOOLS } from "@shared/mcp-public-info";

export default function McpPublicLandingPage() {
  useDocumentHead({
    title: "AI Integration (MCP) | AL WAKEELO - Pakistan's AI Legal Assistant",
    description: "Al Wakeelo MCP access on all plans, connection instructions, full tool list and dated collection inventory.",
    path: "/mcp-info",
  });

  const { user } = useAuth();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const handleCopy = (text: string, identifier: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(identifier);
    toast({ title: "Copied to clipboard" });
    setTimeout(() => setCopiedText(null), 2000);
  };

  const desktopConfigSample = `{
  "mcpServers": {
    "alwakeelo": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://www.alwakeelo.com/api/mcp?token=YOUR_API_KEY"
      ]
    }
  }
}`;

  return (
    <div className="space-y-12 fade-in max-w-5xl mx-auto pb-16">
      {/* Header Banner */}
      <section className="text-center space-y-4 py-8 relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-10 -translate-y-10 w-44 h-44 rounded-full bg-primary/5 blur-3xl" />
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-amber-500/10 border border-amber-500/20 rounded-full text-xs text-amber-500 font-bold uppercase tracking-widest">
          <Sparkles size={12} className="animate-pulse" />
          Model Context Protocol
        </div>
        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-foreground" style={{ fontFamily: "'Playfair Display', serif" }}>
          Connect AL WAKEELO RAG <br/>
          <span className="text-primary italic">directly to your own AI App</span>
        </h1>
        <p className="text-sm md:text-base text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          Connect a compatible AI client to Al Wakeelo's Pakistani legal research and account tools through MCP.
        </p>
        <a href={MCP_INFO_URL} className="inline-block text-sm text-primary underline">
          Public reference: plans, all {MCP_PUBLIC_TOOLS.length} tools and collection counts dated 4 December 2026
        </a>
      </section>

      {/* CTA Box to get API Key */}
      <div className="rounded-3xl border border-primary/30 bg-primary/10 p-6 md:p-8 text-center space-y-4 relative overflow-hidden">
        <h2 className="text-xl font-bold" style={{ fontFamily: "'Playfair Display', serif" }}>
          Generate Your AL WAKEELO API Key to Connect
        </h2>
        <p className="text-xs md:text-sm text-muted-foreground max-w-xl mx-auto">
          Personal MCP keys and API access are available on Free Starter, Standard, Pro, Chamber and Enterprise, subject to existing usage limits. In Settings, enter an integration name to enable Generate API Key. A Chamber upgrade is not required.
        </p>
        <div className="flex justify-center gap-3">
          {user ? (
            <button
              onClick={() => navigate("/settings")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              <Key size={13} />
              Go to API Settings
              <ArrowRight size={12} />
            </button>
          ) : (
            <>
              <button
                onClick={() => navigate("/auth?mode=register")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                <UserPlus size={13} />
                Create Free Account
              </button>
              <button
                onClick={() => navigate("/auth?mode=login")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-5 py-2.5 text-xs font-bold text-foreground hover:bg-card/75 transition-colors"
              >
                Log In
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs for different Clients */}
      <Tabs defaultValue="claude" className="w-full space-y-6">
        <TabsList className="grid w-full grid-cols-3 h-11">
          <TabsTrigger value="claude" className="text-xs md:text-sm flex items-center gap-2">
            <Cpu size={14} />
            Claude Connectors
          </TabsTrigger>
          <TabsTrigger value="chatgpt" className="text-xs md:text-sm flex items-center gap-2">
            <Compass size={14} />
            ChatGPT / MCP
          </TabsTrigger>
          <TabsTrigger value="gemini" className="text-xs md:text-sm flex items-center gap-2">
            <Terminal size={14} />
            Other clients
          </TabsTrigger>
        </TabsList>

        {/* CLAUDE CONTENT */}
        <TabsContent value="claude" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Claude Web App */}
            <Card className="preview-surface rounded-2xl border-[hsl(var(--preview-border))]">
              <CardHeader className="p-5 pb-3">
                <div className="h-8 w-8 rounded-lg bg-orange-500/10 text-orange-400 flex items-center justify-center mb-2">
                  <Compass size={16} />
                </div>
                <CardTitle className="text-base font-bold">Claude Web App (Connectors)</CardTitle>
                <CardDescription className="text-xs">Connect directly in the Claude web client interface.</CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4 text-xs text-muted-foreground leading-relaxed">
                <ol className="list-decimal list-inside space-y-2.5">
                  <li>
                    Open <a href="https://claude.ai" target="_blank" rel="noreferrer" className="text-primary hover:underline inline-flex items-center gap-0.5">claude.ai <ExternalLink size={10} /></a> and log in.
                  </li>
                  <li>
                    Navigate to **Settings** → **Connectors** (or type <kbd className="px-1.5 py-0.5 bg-muted rounded border text-[10px]">/</kbd> in chat).
                  </li>
                  <li>
                    Click **Add Custom Connector**.
                  </li>
                  <li>
                    Paste your AL WAKEELO URL (containing your secure token):
                    <div className="flex items-center gap-1.5 mt-1.5 bg-background border rounded px-2 py-1 font-mono text-[10px] text-foreground truncate select-all">
                      <span>https://www.alwakeelo.com/api/mcp?token=YOUR_API_KEY</span>
                    </div>
                  </li>
                  <li>
                    Click **Connect**. Claude will verify and load all legal search tools instantly!
                  </li>
                </ol>
              </CardContent>
            </Card>

            {/* Claude Desktop App */}
            <Card className="preview-surface rounded-2xl border-[hsl(var(--preview-border))]">
              <CardHeader className="p-5 pb-3">
                <div className="h-8 w-8 rounded-lg bg-orange-500/10 text-orange-400 flex items-center justify-center mb-2">
                  <Terminal size={16} />
                </div>
                <CardTitle className="text-base font-bold">Claude Desktop App (Local Config)</CardTitle>
                <CardDescription className="text-xs">Add AL WAKEELO as a native local MCP server configuration.</CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4 text-xs text-muted-foreground leading-relaxed">
                <ol className="list-decimal list-inside space-y-2.5">
                  <li>
                    Open the Claude Desktop configuration file:
                    <ul className="list-disc list-inside pl-4 mt-1 space-y-1 text-muted-foreground">
                      <li>**macOS:** <code className="font-mono text-[10px] bg-background border px-1 rounded">~/Library/Application Support/Claude/claude_desktop_config.json</code></li>
                      <li>**Windows:** <code className="font-mono text-[10px] bg-background border px-1 rounded">%APPDATA%\Claude\claude_desktop_config.json</code></li>
                    </ul>
                  </li>
                  <li>
                    Paste this snippet into your <code className="font-mono text-[10px] bg-background px-1 rounded">mcpServers</code> config (replace <code className="font-mono text-[10px]">YOUR_API_KEY</code> with your AL WAKEELO token):
                  </li>
                </ol>
                <div className="relative mt-2">
                  <pre className="p-3 rounded-lg bg-background border text-[9px] font-mono text-foreground overflow-x-auto whitespace-pre">
                    {desktopConfigSample}
                  </pre>
                  <Button 
                    onClick={() => handleCopy(desktopConfigSample, "claude-desktop")} 
                    size="sm" 
                    variant="outline" 
                    className="absolute right-2 top-2 h-7 w-7 p-0"
                  >
                    {copiedText === "claude-desktop" ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* CHATGPT CONTENT */}
        <TabsContent value="chatgpt" className="space-y-6 outline-none">
          <Card className="preview-surface rounded-2xl border-[hsl(var(--preview-border))]">
            <CardHeader className="p-5 pb-3">
              <div className="h-8 w-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-2">
                <Compass size={16} />
              </div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold">Remote MCP Integration</CardTitle>
                <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-full">Remote MCP</span>
              </div>
              <CardDescription className="text-xs">Connect through your client's supported remote MCP connector settings.</CardDescription>
            </CardHeader>
            <CardContent className="px-5 pb-5 space-y-4 text-xs text-muted-foreground leading-relaxed">
              <a
                href={MCP_CHATGPT_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground hover:bg-primary/90"
              >
                Open Al Wakeelo in ChatGPT <ExternalLink size={14} />
              </a>
              <div className="p-3 rounded-xl bg-background border border-border/60 space-y-1">
                <span className="text-[10.5px] font-bold text-foreground block">Official Integration URL:</span>
                <div className="flex items-center justify-between gap-2 bg-muted/50 p-2 rounded-lg font-mono text-[10.5px] text-primary select-all">
                  <span>https://www.alwakeelo.com/api/mcp</span>
                  <Button 
                    onClick={() => handleCopy("https://www.alwakeelo.com/api/mcp", "chatgpt-url")}
                    size="sm" 
                    variant="ghost" 
                    className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                  >
                    {copiedText === "chatgpt-url" ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  </Button>
                </div>
              </div>

              <ol className="list-decimal list-inside space-y-3 pl-1">
                <li>Use an AI client or workspace that supports a custom remote MCP connection.</li>
                <li>Add the endpoint above in that client's connector configuration. Menus and availability depend on the client and workspace.</li>
                <li>Use the advertised OAuth flow, or supply your personal API key when the client supports token authentication.</li>
                <li>For HTTP API / action integrations, use the public <a href="https://www.alwakeelo.com/api/mcp/openapi.json" className="text-primary underline">OpenAPI schema</a>. It is distinct from the MCP transport.</li>
              </ol>
            </CardContent>
          </Card>
        </TabsContent>

        {/* GEMINI CONTENT */}
        <TabsContent value="gemini" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Other clients */}
            <Card className="preview-surface rounded-2xl border-[hsl(var(--preview-border))]">
              <CardHeader className="p-5 pb-3">
                <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center mb-2">
                  <Compass size={16} />
                </div>
                <CardTitle className="text-base font-bold">Other Remote MCP Clients</CardTitle>
                <CardDescription className="text-xs">Configure a compatible client using its remote MCP settings.</CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4 text-xs text-muted-foreground leading-relaxed">
                <ol className="list-decimal list-inside space-y-2.5">
                  <li>
                    Open the remote MCP / connector settings supported by your AI client.
                  </li>
                  <li>
                    Create a remote Streamable HTTP connection.
                  </li>
                  <li>
                    Authenticate with your personal key or the advertised OAuth flow, as supported by the client.
                  </li>
                  <li>
                    Paste your AL WAKEELO URL:
                    <div className="flex items-center gap-1.5 mt-1.5 bg-background border rounded px-2 py-1 font-mono text-[10px] text-foreground truncate select-all">
                      <span>https://www.alwakeelo.com/api/mcp?token=YOUR_API_KEY</span>
                    </div>
                  </li>
                  <li>
                    Save the connection and confirm that the client can list the registered tools before starting a research request.
                  </li>
                </ol>
              </CardContent>
            </Card>

            {/* Gemini CLI */}
            <Card className="preview-surface rounded-2xl border-[hsl(var(--preview-border))]">
              <CardHeader className="p-5 pb-3">
                <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center mb-2">
                  <Terminal size={16} />
                </div>
                <CardTitle className="text-base font-bold">Gemini CLI (Developer Setup)</CardTitle>
                <CardDescription className="text-xs">Connect using Google's command line developer tool.</CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4 text-xs text-muted-foreground leading-relaxed">
                <ol className="list-decimal list-inside space-y-2.5">
                  <li>
                    Open the Gemini CLI configuration file:
                    <code className="font-mono text-[10px] bg-background border block p-2 rounded mt-1.5 overflow-x-auto select-all">
                      ~/.config/google-gemini-cli/settings.json
                    </code>
                  </li>
                  <li>
                    Add the remote bridge transport configuration under the <code className="font-mono text-[10px] bg-background px-1 rounded">mcpServers</code> section:
                  </li>
                </ol>
                <div className="relative mt-2">
                  <pre className="p-3 rounded-lg bg-background border text-[9px] font-mono text-foreground overflow-x-auto whitespace-pre">
                    {`"mcpServers": {
  "alwakeelo": {
    "command": "npx",
    "args": [
      "-y",
      "mcp-remote",
      "https://www.alwakeelo.com/api/mcp?token=YOUR_API_KEY"
    ]
  }
}`}
                  </pre>
                  <Button 
                    onClick={() => handleCopy(`"mcpServers": {\n  "alwakeelo": {\n    "command": "npx",\n    "args": [\n      "-y",\n      "mcp-remote",\n      "https://www.alwakeelo.com/api/mcp?token=YOUR_API_KEY"\n    ]\n  }\n}`, "gemini-cli")}
                    size="sm" 
                    variant="outline" 
                    className="absolute right-2 top-2 h-7 w-7 p-0"
                  >
                    {copiedText === "gemini-cli" ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* RAG Tools Details */}
      <Card className="preview-surface rounded-2xl border-[hsl(var(--preview-border))]">
        <CardHeader className="p-5 pb-3 flex flex-row items-center gap-2">
          <BookOpen size={16} className="text-primary" />
          <div>
            <CardTitle className="text-base font-bold">Registered MCP Tools ({MCP_PUBLIC_TOOLS.length})</CardTitle>
            <CardDescription className="text-xs">Research, drafting and account tools. Availability follows account permissions and existing usage limits.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="px-5 pb-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          {MCP_PUBLIC_TOOLS.map(tool => (
            <div key={tool.name} className="p-3 bg-background border rounded-xl space-y-1">
              <code className="text-primary font-bold font-mono text-[10px]">{tool.name}</code>
              <p className="text-[10.5px] text-muted-foreground leading-normal">{tool.description}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
