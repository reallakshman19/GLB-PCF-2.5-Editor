/**
 * js/renderer/scene-self-check.js
 *
 * Self-check runner for SceneRenderer capability registration in development mode.
 */

export async function runSceneRendererSelfCheck(SceneRenderer, capabilities) {
  const { MOCK_PCF_TEXT, MOCK_EXPECTED } = await import('../../js/mock/mock-data.js');
  const { parsePcf } = await import('../../domains/piping/parser.js');
  const { domain } = await import('../../domains/piping/index.js');
  const failures = [];
  const container = document.createElement('div');
  container.style.width = '800px';
  container.style.height = '600px';
  document.body.appendChild(container);
  try {
    const components = parsePcf(MOCK_PCF_TEXT, { info: () => {}, warn: () => {}, error: () => {}, count: () => 0 });
    const renderer = new SceneRenderer(container);
    renderer.loadComponents(components, domain);
    let meshCount = 0;
    renderer._meshGroup.traverse((child) => { if (child.isMesh) meshCount += 1; });
    if (meshCount < MOCK_EXPECTED.scene.meshCountMin) failures.push(`meshCount: expected >= ${MOCK_EXPECTED.scene.meshCountMin}, got ${meshCount}`);
    renderer.dispose();
  } catch (err) {
    failures.push(`Renderer threw error: ${err.message}`);
  } finally {
    container.parentNode?.removeChild(container);
  }
  const pass = failures.length === 0;
  if (pass) capabilities.ready('scene-renderer');
  else capabilities.fail('scene-renderer', failures);
  return { pass, failures };
}
