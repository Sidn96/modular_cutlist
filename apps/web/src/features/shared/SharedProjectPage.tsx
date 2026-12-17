import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { projectMaterials, type PlanInput } from '@panelura/contracts';
import { api, errorMessage } from '../../lib/api';
import { EngineClient, type PlanResult } from '../../lib/engine/client';
import { CutListTable } from '../../components/CutListTable';
import { SheetView } from '../../components/SheetView';
import { ErrorBanner, PageLoader } from '../../components/common/ui';
import { BomTable } from '../editor/panels';

/** Public read-only view: results are computed in the browser from the shared inputs. */
export function SharedProjectPage() {
  const { token } = useParams<{ token: string }>();
  const [project, setProject] = useState<{ name: string; inputs: PlanInput } | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const engine = useRef<EngineClient | null>(null);

  useEffect(() => {
    engine.current = new EngineClient(setPlan);
    api<{ name: string; inputs: PlanInput }>(`/v1/shared/${token}`)
      .then((p) => { setProject(p); engine.current!.request(p.inputs); })
      .catch((e) => setError(errorMessage(e)));
    return () => engine.current?.dispose();
  }, [token]);

  if (error) return <div className="p-6"><ErrorBanner message={error} /></div>;
  if (!project || !plan) return <PageLoader />;
  const out = plan.result.ok ? plan.result.value : null;
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="text-lg font-semibold">{project.name} <span className="text-sm font-normal text-muted">· shared read-only</span></h1>
      {!out ? <ErrorBanner message="This shared design has errors and cannot be shown." /> : (
        <>
          <section className="panel"><CutListTable panels={out.cabinet.panels} materials={projectMaterials(project.inputs)} /></section>
          <section className="panel"><BomTable bom={out.bom} bandThicknessMm={project.inputs.extraCabinets?.length ? undefined : project.inputs.cabinet.edgeBandThicknessMm} /></section>
          <section className="panel"><SheetView sheets={out.nest.sheets} /></section>
        </>
      )}
    </div>
  );
}
