import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
// Integrated delivery scope: imports, architectural reconstruction, Studio edits/capture,
// rendering and their persistence/credit boundaries. Unrelated administration/photo workflows
// are covered by their existing commands, not silently counted as validated here.
const scope=/^(cad-|dwg-|ifc-|architecture-|canonical-|wall-|opening-|rooms?-|room-|building-|review-|source-curve-|drawing-calibration|video-handler|reconstruction-|rebuild-|pdf-|raster-|plan-|page-scale-|printed-|masonry-|partition-|assisted-|documented-|document-|upload-|multi-level-|level-registration|semantic-|stairs-|validated-section|scene-|studio-|simple-edit-|edit-persistence-|save-edits-|entity-panel-|material-|furniture-|asset-to-|decor-|design-|render-|image-render-|presentation-|credit-|billing-credits|e2e-multiplan|import-geometry|use-plan-analysis|openai-plan-analysis|openrouter-plan-analysis|autodesk-dwg|site-|palm-|vegetation-|virtual-tour|project-|create-project-|multi-provider-capabilities|model-capabilities|ai-selection|user-api-keys)/;
const available=readdirSync(new URL('../tests/',import.meta.url)).filter(f=>f.endsWith('.test.ts')).sort();
const files=available.filter(f=>scope.test(f));
console.log(`Review validation: ${files.length}/${available.length} test files selected.`);
console.log('External/private fixtures remain explicit test skips; a skip is not a validation of that document.');
const result=spawnSync(process.execPath,['--experimental-strip-types','--test','--test-concurrency=2',...files.map(f=>`tests/${f}`)],{stdio:'inherit'});
process.exit(result.status??1);
