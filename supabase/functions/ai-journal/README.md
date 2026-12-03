# Supabase Edge Function — `ai-journal` (Gemini)

Cette Edge Function rédige automatiquement la page de **Journal** d’une journée à partir des étapes saisies dans le **Planning** (activités, repas, transports, météo), en gardant votre clé API Gemini 100 % côté serveur.

## Mise en service (2 minutes)

### 1. Obtenir une clé API Gemini
1. Rendez-vous sur [Google AI Studio — API Keys](https://aistudio.google.com/apikey).
2. Cliquez sur **Create API key** et copiez la clé (`AIza...`).

### 2. Ajouter le secret dans Supabase
Dans [Supabase Dashboard → Edge Functions → Secrets](https://supabase.com/dashboard/project/vbrbmokrgkxqmcihryns/functions/secrets) :
- **Name** : `GEMINI_API_KEY`
- **Value** : votre clé `AIza...`
- *(Optionnel)* **Name** : `GEMINI_MODEL` — par défaut `gemini-2.5-flash`.

### 3. Déployer la fonction `ai-journal`
Depuis le [Supabase Dashboard → Edge Functions](https://supabase.com/dashboard/project/vbrbmokrgkxqmcihryns/functions) :
- Cliquez sur **Deploy a new function → Via Editor**, nommez-la **`ai-journal`**, collez le contenu de `supabase/functions/ai-journal/index.ts`, puis cliquez sur **Deploy function**.

*(Ou via la CLI Supabase : `supabase functions deploy ai-journal`)*
