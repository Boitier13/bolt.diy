import { InvalidToolInputError, type ToolCallRepairFunction, type ToolSet } from 'ai';
import { agentPlanSchema } from './agent-loop';
import { projectToolDefinitions } from '~/lib/runtime/projectMcp.shared';

const patchInputSchema = projectToolDefinitions.project_patch_file.inputSchema;
const writeInputSchema = projectToolDefinitions.project_write_file.inputSchema;
const replaceLinesInputSchema = projectToolDefinitions.project_replace_lines.inputSchema;

function parseInput(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function normalizeLineRange(range: unknown): unknown {
  if (typeof range === 'string') {
    const json = parseInput(range);

    if (json !== undefined) {
      range = json;
    } else {
      const pair = /^\s*\{\s*(start|end)\s*:\s*(\d+)\s*,\s*(start|end)\s*:\s*(\d+)\s*\}\s*$/.exec(range);

      if (pair && pair[1] !== pair[3]) {
        return { [pair[1]]: Number(pair[2]), [pair[3]]: Number(pair[4]) };
      }
    }
  }

  return Array.isArray(range) && range.length === 2 ? { start: range[0], end: range[1] } : range;
}

/** Correct known formatting mistakes while preserving the model's intended plan or edit. */
export const repairBuildToolCall: ToolCallRepairFunction<ToolSet> = async ({ toolCall, error }) => {
  if (
    !InvalidToolInputError.isInstance(error) ||
    (toolCall.toolName !== 'agent_plan' && toolCall.toolName !== 'project_patch_file')
  ) {
    return null;
  }

  const input = parseInput(toolCall.input);

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }

  const args = input as Record<string, unknown>;

  if (toolCall.toolName === 'agent_plan') {
    const { criteria } = args;

    if (
      !Array.isArray(criteria) ||
      !criteria.every((description) => typeof description === 'string' && description.trim())
    ) {
      return null;
    }

    const repaired = agentPlanSchema.safeParse({
      ...args,
      criteria: criteria.map((description, index) => ({ id: `criterion-${index + 1}`, description })),
    });

    return repaired.success ? { ...toolCall, input: JSON.stringify(repaired.data) } : null;
  }

  const { replacementReason, ...patchArgs } = args;
  const range = normalizeLineRange(patchArgs.lineRange);

  if (replacementReason !== undefined && typeof replacementReason !== 'string') {
    return null;
  }

  if (range === patchArgs.lineRange && replacementReason === undefined) {
    return null;
  }

  if (range !== patchArgs.lineRange) {
    patchArgs.lineRange = range;
  }

  const repaired = patchInputSchema.safeParse(patchArgs);

  return repaired.success ? { ...toolCall, input: JSON.stringify(repaired.data) } : null;
};

/** Report schema requirements without including the raw call, values, or arbitrary field names. */
export function getProjectPatchInputHint(rawInput: string) {
  const input = parseInput(rawInput);

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return 'Envoyez un seul objet JSON valide avec les arguments du patch.';
  }

  const result = patchInputSchema.safeParse(input);

  if (result.success) {
    return 'Utilisez le schéma d’entrée de patch déclaré.';
  }

  const hints = result.error.issues.map((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return issue.path.length === 0 && issue.keys.length === 1 && issue.keys[0] === 'replacementReason'
        ? 'Remove replacementReason. It belongs to project_write_file.'
        : 'Remove fields outside the patch schema.';
    }

    switch (issue.path[0]) {
      case 'lineRange':
        return 'Utilisez lineRange comme objet avec les champs start et end (entiers positifs).';
      case 'expectedRevision':
        return 'Copy expectedRevision from the latest numbered read.';
      case 'path':
        return 'Fournissez le chemin du fichier sous forme de chaîne non vide.';
      case 'newText':
        return 'Fournissez newText sous forme de chaîne avec le code de remplacement.';
      case 'oldText':
        return 'Fournissez une chaîne oldText non vide pour un patch avec correspondance exacte.';
      case 'expectedContent':
        return 'Omit expectedContent when patching a numbered range.';
      default:
        return 'Fournissez soit lineRange, soit oldText (un seul). Pour les éditions numérotées, utilisez project_replace_lines avec startLine et endLine issus de la lecture.';
    }
  });

  return [...new Set(hints)].join(' ');
}

export function getProjectWriteInputHint(rawInput: string) {
  const input = parseInput(rawInput);

  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length === 0) {
    return 'Envoyez un seul objet JSON complet avec path et content. Si une longue réponse source a été tronquée, divisez l’implémentation en plusieurs fichiers complets.';
  }

  const result = writeInputSchema.safeParse(input);

  if (result.success) {
    return 'Utilisez le schéma d’entrée d’écriture de fichier déclaré.';
  }

  const hints = result.error.issues.map((issue) => {
    switch (issue.path[0]) {
      case 'path':
        return 'Fournissez le chemin du fichier sous forme de chaîne non vide.';
      case 'content':
        return 'Fournissez le contenu complet du fichier sous forme de chaîne avec de vrais sauts de ligne.';
      case 'overwrite':
        return 'Fournissez overwrite sous forme de booléen ou omettez-le.';
      case 'replacementReason':
        return 'Omit replacementReason or supply a string of at most 500 characters.';
      default:
        return 'Remove fields outside the file write schema.';
    }
  });

  return [...new Set(hints)].join(' ');
}

export function getProjectReplaceLinesInputHint(rawInput: string) {
  const input = parseInput(rawInput);

  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length === 0) {
    return 'Send one complete JSON object with path, startLine, endLine, expectedRevision, and newText. For a full-file replacement, use project_write_file with complete source.';
  }

  const result = replaceLinesInputSchema.safeParse(input);

  if (result.success) {
    return 'Utilisez le schéma d’entrée d’édition numérotée déclaré.';
  }

  const hints = result.error.issues.map((issue) => {
    switch (issue.path[0]) {
      case 'path':
        return 'Fournissez le chemin du fichier sous forme de chaîne non vide.';
      case 'startLine':
      case 'endLine':
        return 'Fournissez startLine et endLine sous forme d’entiers JSON positifs issus de la lecture numérotée.';
      case 'expectedRevision':
        return 'Copy the entire revision from the latest numbered read into expectedRevision.';
      case 'newText':
        return 'Fournissez newText sous forme de chaîne avec les lignes de remplacement complètes.';
      default:
        return 'Remove fields outside the numbered edit schema.';
    }
  });

  return [...new Set(hints)].join(' ');
}
