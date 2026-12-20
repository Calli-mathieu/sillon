// Assistant intégré, via l'API Claude (clé API, ou identifiants déjà présents sur la machine).

import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT, TOOLS, userContent } from './prompt.mjs';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const supportsFallback = (model) => /opus-5|fable-5|sonnet-5-5/.test(model);

export function createApiAgent() {
  let messages = [];
  let useFallback = true;

  async function turn({ apiKey, model, text, state, execTool, emit, signal }) {
    const client = apiKey ? new Anthropic({ apiKey }) : new Anthropic();
    const mark = messages.length;
    messages.push({ role: 'user', content: userContent(text, state) });
    try {
      for (let i = 0; i < 30; i++) {
        const params = {
          model,
          max_tokens: 32000,
          system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          tools: TOOLS,
          messages,
        };
        const withFallback = useFallback && supportsFallback(model);
        let message;
        try {
          const stream = withFallback
            ? client.beta.messages.stream({ ...params, betas: [FALLBACK_BETA], fallbacks: 'default' }, { signal })
            : client.messages.stream(params, { signal });
          stream.on('text', (delta) => emit({ type: 'text', text: delta }));
          message = await stream.finalMessage();
        } catch (err) {
          // Si la plateforme refuse le paramètre de repli, on continue sans lui.
          if (withFallback && err instanceof Anthropic.BadRequestError && /fallback|beta/i.test(err.message)) { useFallback = false; i--; continue; }
          throw err;
        }
        messages.push({ role: 'assistant', content: message.content });
        if (message.stop_reason === 'refusal') throw new Error("La demande a été refusée par le modèle.");
        const calls = message.content.filter((b) => b.type === 'tool_use');
        if (message.stop_reason === 'max_tokens' && calls.length) throw new Error('Réponse tronquée : essayez une demande plus ciblée.');
        if (message.stop_reason !== 'tool_use' || !calls.length) return;
        const results = [];
        for (const call of calls) {
          let content, isError = false;
          try { content = JSON.stringify(await execTool(call.name, call.input)); } catch (e) { content = String(e.message || e); isError = true; }
          results.push({ type: 'tool_result', tool_use_id: call.id, content, is_error: isError || undefined });
        }
        messages.push({ role: 'user', content: results });
        emit({ type: 'step' });
      }
      throw new Error("L'assistant a fait trop d'étapes sans conclure.");
    } catch (err) {
      // Un tour interrompu laisserait l'historique dans un état invalide : on le retire.
      const last = messages[messages.length - 1];
      const clean = last && last.role === 'assistant' && !last.content.some((b) => b.type === 'tool_use');
      if (!clean) messages.length = mark;
      throw friendly(err);
    }
  }

  return { turn, reset() { messages = []; } };
}

function friendly(err) {
  if (err instanceof Anthropic.APIUserAbortError) return Object.assign(new Error('Interrompu.'), { aborted: true });
  if (err instanceof Anthropic.AuthenticationError) return new Error("Clé API refusée. Vérifiez-la dans les réglages de l'assistant.");
  if (err instanceof Anthropic.PermissionDeniedError) return new Error("Cette clé API n'a pas accès à ce modèle.");
  if (err instanceof Anthropic.RateLimitError) return new Error('Limite de requêtes atteinte. Réessayez dans un instant.');
  if (err instanceof Anthropic.APIConnectionError) return new Error('Connexion impossible à l\'API Claude. Vérifiez votre connexion internet.');
  if (err instanceof Anthropic.APIError) return new Error(/credit balance/i.test(err.message) ? 'Crédits API épuisés sur ce compte.' : `Erreur de l'API Claude : ${err.message}`);
  if (/apiKey|authToken|credentials/i.test(String(err.message))) return new Error("Aucune clé API. Ajoutez-en une dans les réglages de l'assistant, ou branchez votre propre Claude (même écran).");
  return err;
}
