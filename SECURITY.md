# Policy di Sicurezza — Book-App

## Segnalazione di una vulnerabilità

Se trovi una vulnerabilità di sicurezza in questo progetto, **non aprire una Issue pubblica**.

Usa invece la funzione **Private Vulnerability Reporting** nella scheda **Security → Advisories** del repository GitHub per segnalarla in modo riservato.

## Misure di sicurezza attive

- **Secret Scanning & Push Protection** attivi su GitHub per impedire l'invio accidentale di chiavi o token.
- **Dependabot Alerts & Security Updates** per il monitoraggio automatico delle dipendenze `npm` e GitHub Actions.
- **CodeQL (`security-extended`)** per l'analisi statica del codice TypeScript/JavaScript.
- **Row Level Security (RLS)** su Supabase: ogni utente può leggere e modificare esclusivamente i propri libri e le proprie note.
- I file `.env` locali sono esclusi da Git tramite `.gitignore`.
