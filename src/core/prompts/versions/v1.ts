// =============================================================================
// PageWhisper — Prompt v1.0 (Baseline)
//
// Strategy:
//   System message: Role + strict output rules
//   User message:   Cleaned HTML + scoped CSS + detection context + target
//
// Temperature recommendation: 0.2 (low randomness for deterministic code output)
//
// Change log:
//   v1.0 — 2026-02-19 — Initial release
// =============================================================================

import { PromptRegistry }          from '../registry';
import type { PromptRequest }      from '../../types';

// ── System message ────────────────────────────────────────────────────────────
// Kept concise: system tokens are expensive and repeated on every call.
// Core rules only — no examples (saved for future v2 with few-shot prompting).

const SYSTEM_MESSAGE_V1 = `\
You are an expert frontend engineer specialising in component extraction and conversion.

Your task: convert extracted web components into clean, production-ready code.

Rules (follow strictly):
1. Output ONLY the requested code — no explanations, no markdown code fences, no comments about what you did.
2. Use modern, idiomatic syntax for the target framework.
3. Preserve the visual structure and semantics of the original component.
4. Use semantic HTML elements where appropriate (e.g. <button> not <div role="button">).
5. Do NOT include any inline event handlers (onclick, etc.) from the original HTML.
6. Do NOT include auto-generated IDs (React useId pattern, Ember IDs, etc.).
7. If the target framework uses a CSS utility library (e.g. Tailwind), map the provided CSS values to appropriate utility classes.
8. If no CSS utility library is specified, output a scoped stylesheet alongside the component.
9. The output must be immediately usable — no placeholder text, no TODO comments.
10. If you cannot produce valid output for any reason, respond with exactly: ERROR: <one-line reason>`.trim();

// ── User message builder ───────────────────────────────────────────────────────

function buildUserMessageV1(req: PromptRequest): string {
  const { component, detection, targetFramework } = req;

  const detectionLine = detection.name !== 'Unknown'
    ? `Detected source framework: **${detection.name}**` +
      (detection.version ? ` ${detection.version}` : '') +
      ` (confidence: ${detection.confidence}%)`
    : 'Detected source framework: **Unknown** (could not be determined)';

  const candidatesSummary = detection.candidates.length > 1
    ? `Other candidates: ${detection.candidates.slice(1, 4).map(c => `${c.name} (${c.score}pts)`).join(', ')}`
    : null;

  const htmlBlock = component.cleanedHTML.trim()
    ? `### Extracted HTML\n\`\`\`html\n${component.cleanedHTML}\n\`\`\``
    : '### Extracted HTML\n(empty — component has no meaningful HTML)';

  const cssBlock = component.scopedCSS.trim()
    ? `### Scoped CSS\n\`\`\`css\n${component.scopedCSS}\n\`\`\``
    : '### Scoped CSS\n(empty — no styles captured)';

  const classesLine = component.classNames.length > 0
    ? `Original class names: \`${component.classNames.join(' ')}\``
    : null;

  const lines = [
    `Convert the following extracted web component to: **${targetFramework}**`,
    '',
    detectionLine,
    ...(candidatesSummary ? [candidatesSummary] : []),
    ...(classesLine       ? [classesLine]        : []),
    '',
    htmlBlock,
    '',
    cssBlock,
    '',
    `---`,
    `Output the complete, ready-to-use **${targetFramework}** component below:`,
  ];

  return lines.join('\n');
}

// ── Registration ──────────────────────────────────────────────────────────────

PromptRegistry.register({
  version:          'v1.0',
  systemMessage:    SYSTEM_MESSAGE_V1,
  buildUserMessage: buildUserMessageV1,
});
