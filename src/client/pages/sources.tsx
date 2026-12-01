import { Bot } from "lucide-react";
import { useApp } from "../context";
import type { Navigate } from "../hooks/use-router";
import { Button } from "../components/ui/button";
import { DataTable, EmptyState, PageBody, PageHeader, Td } from "../components/shared";
import { useHandOff } from "./overview";

export function SourcesPage({ navigate }: { navigate: Navigate }) {
  const { overview } = useApp();
  const { busy, handOff } = useHandOff(navigate);
  const report = overview?.report;
  return (
    <>
      <PageHeader title="Sources" meta={report ? `${report.sources.length} sites cited` : undefined} />
      {!report ? (
        <EmptyState title="Sources appear after the first finished run." />
      ) : (
        <PageBody>
          <p className="max-w-3xl text-sm text-muted-foreground">
            The sites AI answers cite. A site cited where a competitor is recommended and you are not is where buyers' answers are being written: a list to get onto, a thread to answer, a wrong fact to correct.
          </p>
          <DataTable head={["Site", "Answers citing it", "Of those, recommending a competitor and not you", ""]}>
            {report.sources.map((s) => (
              <tr key={s.domain}>
                <Td>
                  <a href={s.example} target="_blank" rel="noreferrer noopener" className="font-medium hover:underline">{s.domain}</a>
                </Td>
                <Td className="tabular">{s.answers}</Td>
                <Td className="tabular">{s.against}</Td>
                <Td className="text-right">
                  {s.against > 0 && (
                    <Button variant="secondary" disabled={busy === `source:${s.domain}`} onClick={() => handOff("source", s.domain, report.run.id)}>
                      <Bot />Draft outreach
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </DataTable>
        </PageBody>
      )}
    </>
  );
}
