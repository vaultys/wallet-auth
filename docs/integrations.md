# Integration catalog and roadmap

## Available in the repository

| Stack | Integration | Validation |
| --- | --- | --- |
| Node.js and TypeScript | `@vaultys/wallet-auth` verifier and browser adapters | Runnable [standalone example](standalone.md#run-the-standalone-starter) |
| Express and Passport | `@vaultys/passport` strategy | Runnable [Express starter](passport.md#run-the-express-starter) and integration test |
| Next.js and Auth.js | `@vaultys/authjs` direct provider and optional VaultysHub provider | Runnable [Next.js example](authjs.md#run-the-direct-authjs-starter) |
| Better Auth | `@vaultys/better-auth` direct plugin | [Setup guide and integration test](better-auth.md) |
| PHP | `vaultys/wallet-auth` Composer client with the private verifier | [Runnable PHP example](php.md#try-the-plain-php-example) |
| Python and FastAPI | `vaultys-wallet-auth` Python client with the private verifier | [Runnable FastAPI example](python.md#run-the-fastapi-example) |
| Django and Flask | Same Python client with framework session APIs | [Configuration recipes](python.md#integrate-into-an-existing-app) |
| Other server languages | [Private verifier HTTP API](verifier-api.md) | Transport used by the tested PHP example |
| Laravel and Symfony | PHP Composer client with framework session APIs | [Configuration recipes](php.md#install-in-an-existing-php-app) |

The packages are available from this repository. Registry publication and tested version ranges are release milestones.

## Planned rollout

Priorities use the 2026 Stack Overflow language and web technology surveys. Usage is the share of respondents to each question, with multiple selections allowed. The order also reflects where existing framework authentication can be reused. [Stack Overflow Developer Survey 2026 language data](https://survey.stackoverflow.co/2026/technology/data/languages) · [Web technologies](https://survey.stackoverflow.co/2026/technology/data/web-framework). Stack Exchange Inc., ODbL 1.0.

| Wave | Ecosystems | What to ship |
| --- | --- | --- |
| 1. JavaScript and PHP | JavaScript 62.0%, TypeScript 43.8%, PHP 17.7% | Publish the npm and Composer packages. Add a reusable React sign-in example and a runnable Laravel starter. Symfony shares the Composer client. |
| 2. Python, JVM, and .NET | Python 58.0%, Java 27.6%, C# 27.1%, Kotlin 10.8% | Publish the existing Python client to PyPI and validate the Django and Flask recipes in runnable apps. Build a self-hosted OIDC bridge and validate it against ASP.NET Core, Spring Security for Java and Kotlin, and Keycloak. |
| 3. Go, Rust, and Ruby | Rust 18.0%, Go 16.5%, Ruby 5.8% | Add a Go module for the standard HTTP server and a Gin recipe, a Rust crate with an Axum starter, and a Ruby gem with a Rails recipe. Keep the clients thin and use the same verifier API. |
| 4. CMS, front ends, and native apps | WordPress 13.3%, Vue 17.2%, Angular 16.0%, Swift 5.9%, Dart 4.9% | Ship a WordPress plugin with admin recovery. Reuse the browser UI for Vue and Angular. For Swift/iOS, Kotlin/Android, and Flutter, validate system-browser sign-in and app callbacks against the OIDC bridge. |

### Cover the rest through shared interfaces

- Any server language that can send HTTP and JSON can use the [verifier API](verifier-api.md) today. Use the [OpenAPI contract](verifier.openapi.yaml) to generate clients. Add shared conformance tests before growing the wrapper list.
- Languages with existing OpenID Connect libraries can use the planned bridge without a Vaultys-specific package. Add configuration examples for additional ecosystems such as Elixir/Phoenix and Scala when their standard client path is verified.
- Keep signing and channel verification in one verifier. Native clients and browser components start the flow and receive the result through the app's backend.

WordPress has a separate deployment case. W3Techs measured it at 39.4% of websites on November 7, 2026. Prioritize a WordPress plugin after the PHP integration has an installable distribution and a tested recovery path. [W3Techs WordPress usage](https://w3techs.com/technologies/details/cm-wordpress)

## Shared release criteria

- Give every supported stack a package install command, a runnable starter, a documented way to configure the verifier or issuer, and a clear account-mapping step.
- Exercise first sign-in, returning sign-in, one-time consumption, and refusal of an attempt from another browser. Test each claimed browser and wallet transport on supported devices.
- Keep one verifier for wallet signatures and channel handling. Direct integrations use the framework's existing account and session APIs. OIDC integrations use a shared standalone issuer. Existing VaultysHub installations can use their current issuer.
- Mark each catalog entry as a tested integration, a recipe, or planned. Publish with version compatibility and release notes.
