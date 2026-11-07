# Integration catalog and roadmap

## Available in the repository

| Stack | Integration | Validation |
| --- | --- | --- |
| Node.js and TypeScript | `@vaultys/wallet-auth` verifier and browser adapters | Runnable [standalone example](../README.md#run-the-standalone-starter) |
| Next.js and Auth.js | `@vaultys/authjs` direct provider and optional VaultysHub provider | Runnable [Next.js example](../README.md#run-the-direct-authjs-starter) |
| Better Auth | `@vaultys/better-auth` direct plugin | [Setup guide and integration test](better-auth.md) |
| PHP | `vaultys/wallet-auth` Composer client with the private verifier | [Runnable PHP example](php.md#try-the-plain-php-example) |
| Laravel and Symfony | PHP Composer client with framework session APIs | [Configuration recipes](php.md#install-in-an-existing-php-app) |

The packages are available from this repository. Registry publication and tested version ranges are release milestones.

## Planned rollout

The figures below are usage among respondents to the 2026 Stack Overflow web technologies question, with 10,281 respondents. Developers could select multiple technologies. PHP gets an early slot because the Composer client already gives Laravel and Symfony a common starting point. [Stack Overflow Developer Survey 2026, Stack Exchange Inc., ODbL 1.0](https://survey.stackoverflow.co/2026/technology/data/web-framework)

| Wave | Targets and survey usage | Deliverables |
| --- | --- | --- |
| 1. JavaScript and PHP | React 41.5%, Next.js 20.6%, Express 15.6%, Laravel 7.6%, Symfony 4.0% | Package and publish the existing Node and PHP libraries, add a reusable React sign-in example and an Express/Passport starter, and turn the Laravel recipe into a runnable framework example. Keep Symfony on the same Composer package. |
| 2. Python and enterprise | ASP.NET Core 19.9%, FastAPI 18.5%, Spring Boot 12.8%, Flask 12.5%, Django 11.3% | Ship a single Python client for FastAPI and Django, then a Flask recipe. Add a self-hosted OpenID Connect bridge using the standalone verifier. Validate ASP.NET Core, Spring Security, and Keycloak against that bridge using their standard OIDC clients. |
| 3. CMS and front ends | WordPress 13.3%, Vue 17.2%, Angular 16.0% | Ship a WordPress plugin with enrollment and admin recovery. Reuse the browser integration in Vue and Angular examples paired with the supported backends. |

WordPress has a separate deployment case. W3Techs measured it at 39.4% of websites on November 7, 2026. Prioritize a WordPress plugin after the PHP integration has an installable distribution and a tested recovery path. [W3Techs WordPress usage](https://w3techs.com/technologies/details/cm-wordpress)

## Shared release criteria

- Give every supported stack a package install command, a runnable starter, a documented way to configure the verifier or issuer, and a clear account-mapping step.
- Exercise first sign-in, returning sign-in, one-time consumption, and refusal of an attempt from another browser. Test each claimed browser and wallet transport on supported devices.
- Keep one verifier for wallet signatures and channel handling. Direct integrations use the framework's existing account and session APIs. OIDC integrations use a shared standalone issuer. Existing VaultysHub installations can use their current issuer.
- Mark each catalog entry as a tested integration, a recipe, or planned. Publish with version compatibility and release notes.
