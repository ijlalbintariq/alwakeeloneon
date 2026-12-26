import { useQuery } from "@tanstack/react-query";

type BulletinSource = {
  id: string;
  title: string;
  issue: string;
  pdfPage: number;
  bulletinUrl: string;
  officialPdfUrl: string | null;
  judgmentId: string | null;
  summary: string;
};

export function BulletinSources({ query, judgmentId }: { query?: string; judgmentId?: string }) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (judgmentId) params.set("judgmentId", judgmentId);
  const { data } = useQuery<BulletinSource[]>({
    queryKey: ["/api/research/lhc-bulletins", params.toString()],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/research/lhc-bulletins?${params}`, {
        credentials: "include", signal,
      });
      if (!response.ok) return [];
      return (await response.json()).summaries;
    },
    enabled: Boolean(query?.trim() || judgmentId),
    staleTime: 0,
  });

  if (!data?.length) return null;
  return (
    <section className="my-4 min-w-0 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <h3 className="text-sm font-semibold">LHC Research Centre bulletin summaries</h3>
      <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">
        {data.map((item) => (
          <li key={item.id} className="space-y-2 py-3">
            <h4 className="text-sm font-medium break-words">{item.title}</h4>
            <p className="text-sm break-words">{item.summary}</p>
            <div className="flex flex-wrap gap-3 text-xs">
              <a className="underline" href={item.bulletinUrl} target="_blank" rel="noopener noreferrer">
                {item.issue}, PDF page {item.pdfPage}
              </a>
              {item.officialPdfUrl && (
                <a className="underline" href={item.officialPdfUrl} target="_blank" rel="noopener noreferrer">
                  Original court PDF
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
