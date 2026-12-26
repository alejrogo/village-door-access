import { VISIT_RETENTION_DAYS } from "@/lib/access.rules";

export const SITE_NAME = "Acceso";
export const SITE_TITLE = "Acceso — código de puerta";
export const SITE_DESCRIPTION =
  "Registro de visitas y código de acceso para las puertas municipales del Ayuntamiento de Aldearrodrigo.";
export const REPO_URL =
  "https://github.com/differentgrowth/village-door-access";
export const LASTMOD_DATE = "2026-12-26";

export const PUBLIC_INDEXABLE_PATHS = [
  "/",
  "/about",
  "/contact",
  "/privacy",
] as const;

export const AGENT_DISCOVERY_LINK_HEADER = [
  '</llms.txt>; rel="describedby"; type="text/markdown"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
  '</index.md>; rel="alternate"; type="text/markdown"',
].join(", ");

const parseQuality = (params: readonly string[]): number => {
  for (const param of params) {
    const trimmed = param.trim().toLowerCase();
    if (!trimmed.startsWith("q=")) {
      continue;
    }
    const raw = trimmed.slice(2).trim();
    if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/u.test(raw)) {
      return 0;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 1;
};

/**
 * RFC 9110 Accept negotiation for `text/markdown` vs `text/html`.
 * Returns true iff `text/markdown` has positive quality >= `text/html` quality.
 */
export const prefersMarkdown = (
  acceptHeader: string | null | undefined
): boolean => {
  if (!acceptHeader?.trim()) {
    return false;
  }
  let markdownQ: number | null = null;
  let htmlQ: number | null = null;

  for (const rawRange of acceptHeader.split(",")) {
    const parts = rawRange.trim().split(";");
    const mediaType = parts[0]?.trim().toLowerCase();
    if (!mediaType) {
      continue;
    }
    const q = parseQuality(parts.slice(1));
    if (mediaType === "text/markdown") {
      markdownQ = markdownQ === null ? q : Math.max(markdownQ, q);
    } else if (mediaType === "text/html") {
      htmlQ = htmlQ === null ? q : Math.max(htmlQ, q);
    }
  }

  return markdownQ !== null && markdownQ > 0 && markdownQ >= (htmlQ ?? 0);
};

export const appendVaryHeader = (
  existing: string | null | undefined,
  token: string
): string => {
  const normalizedTarget = token.trim().toLowerCase();
  const values = (existing ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (values.some((item) => item.toLowerCase() === normalizedTarget)) {
    return values.join(", ");
  }
  values.push(token.trim());
  return values.join(", ");
};

export const normalizeSiteOrigin = (rawOrigin: string): string => {
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // Fallback below when origin is invalid.
  }
  return "http://127.0.0.1:8080";
};

export const canonicalUrlFor = (origin: string, pathname: string): string => {
  const safeOrigin = normalizeSiteOrigin(origin);
  const cleanPath =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname || "/";
  return new URL(cleanPath, `${safeOrigin}/`).href;
};

export const buildHomeJsonLd = (origin: string) => {
  const base = normalizeSiteOrigin(origin);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        applicationCategory: "UtilitiesApplication",
        description: SITE_DESCRIPTION,
        inLanguage: "es",
        isAccessibleForFree: true,
        name: SITE_TITLE,
        operatingSystem: "Any",
        provider: {
          "@id": `${base}/#organization`,
        },
        url: `${base}/`,
      },
      {
        "@id": `${base}/#organization`,
        "@type": "Organization",
        address: {
          "@type": "PostalAddress",
          addressCountry: "ES",
          addressLocality: "Aldearrodrigo",
          addressRegion: "Salamanca",
        },
        contactPoint: {
          "@type": "ContactPoint",
          availableLanguage: ["es"],
          contactType: "customer support",
          url: `${base}/contact`,
        },
        description:
          "Ayuntamiento de Aldearrodrigo, responsable del registro de visitas y códigos de acceso municipales.",
        name: "Ayuntamiento de Aldearrodrigo",
        sameAs: [REPO_URL],
        url: `${base}/`,
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Elige la puerta en la página principal, escribe tu nombre y apellidos y pulsa Registrar visita para ver el código de cuatro cifras vigente.",
            },
            name: "¿Cómo se obtiene el código de acceso de la puerta?",
          },
          {
            "@type": "Question",
            acceptedAnswer: {
              "@type": "Answer",
              text: `El nombre de cada visita se utiliza únicamente para el registro de acceso municipal y se borra automáticamente a los ${VISIT_RETENTION_DAYS} días.`,
            },
            name: "¿Cuánto tiempo se guarda el nombre del registro de visitas?",
          },
        ],
      },
    ],
  };
};

export const renderRobotsTxt = (origin: string): string => {
  const base = normalizeSiteOrigin(origin);
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /login",
    "",
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].join("\n");
};

export const renderSitemapXml = (origin: string): string => {
  const base = normalizeSiteOrigin(origin);
  const urls = PUBLIC_INDEXABLE_PATHS.map(
    (routePath) =>
      `  <url>\n    <loc>${canonicalUrlFor(base, routePath)}</loc>\n    <lastmod>${LASTMOD_DATE}</lastmod>\n  </url>`
  ).join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>",
    "",
  ].join("\n");
};

export const renderLlmsTxt = (origin: string): string => {
  const base = normalizeSiteOrigin(origin);
  return [
    `# ${SITE_NAME} — Village Door Access`,
    "",
    "> Open-source municipal door access log for Ayuntamiento de Aldearrodrigo. Visitors choose a Location, record a Visit with their name, and view that Location's current four-digit Access Code. Operators sign in with one shared Password to manage Locations and rotate codes.",
    "",
    "## When to use",
    "",
    "- Use when a Visitor needs instructions to record a Visit at an active municipal Location and reveal the current door Access Code.",
    "- Use when checking RGPD data-retention policy (Visit rows containing names are automatically deleted after 90 days while anonymous lifetime Location visit counts remain).",
    "- Use when directing a municipal Operator to `/login` to manage Locations, QR stickers, Visit logs, and Access Code rotations.",
    "- Do not use automated scrapers to extract door Access Codes; codes are only shown after an individual Visitor submits a Visit form on `/`.",
    "",
    "## Public pages",
    "",
    `- [Home — Registrar visita](${base}/): Visitor entry form to select an active Location, register a Visit, and view the current Access Code.`,
    `- [Markdown overview](${base}/index.md): Machine-readable Markdown summary of the application.`,
    `- [Acerca de](${base}/about): Overview of how municipal Locations, Visits, Access Codes, and Operator management work.`,
    `- [Contacto](${base}/contact): How to contact Ayuntamiento de Aldearrodrigo for door access incidents or RGPD requests.`,
    `- [Privacidad](${base}/privacy): RGPD storage limitation policy (${VISIT_RETENTION_DAYS}-day automatic erasure of Visitor names).`,
    `- [Sitemap](${base}/sitemap.xml): XML sitemap of public indexable pages.`,
    "",
    "## Operator area",
    "",
    `- [Acceso de gestión](${base}/login): Shared-Password sign-in for municipal Operators (not public content).`,
    "",
    "## Source code",
    "",
    `- [GitHub repository](${REPO_URL}): Open-source MIT codebase.`,
    "",
  ].join("\n");
};

export const renderAgentSkillDoc = (origin: string): string => {
  const base = normalizeSiteOrigin(origin);
  return [
    "---",
    "name: village-door-access",
    "description: Use when helping a Visitor understand how to record a Visit and obtain a municipal door Access Code, or answering RGPD retention and Operator sign-in questions for Ayuntamiento de Aldearrodrigo.",
    "---",
    "",
    "# Village Door Access",
    "",
    "## When to use",
    "",
    "Use when a user asks how to enter a municipal Location managed by Ayuntamiento de Aldearrodrigo, how the 90-day Visit retention rule works, or where Operators rotate Access Codes.",
    "",
    "## Public entry points",
    "",
    `- Visitor Visit form: ${base}/`,
    `- About the service: ${base}/about`,
    `- Contact and support: ${base}/contact`,
    `- RGPD privacy notice: ${base}/privacy`,
    `- LLMs guide: ${base}/llms.txt`,
    "",
    "## Security and privacy rules",
    "",
    "- Never display or guess a Location's Access Code without a real Visitor Visit submission on `/`.",
    `- Visit rows storing names are deleted automatically after ${VISIT_RETENTION_DAYS} days.`,
    "- Operator administration lives at `/login` and `/admin` behind the municipal shared Password.",
    "",
  ].join("\n");
};

export const buildAgentSkillsIndex = (origin: string, skillDigest: string) => {
  const base = normalizeSiteOrigin(origin);
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [
      {
        description:
          "Use when helping a Visitor record a Visit for a municipal door Access Code, explaining 90-day RGPD retention, or guiding an Operator to /login.",
        digest: `sha256:${skillDigest}`,
        name: "village-door-access",
        type: "skill-md",
        url: `${base}/.well-known/agent-skills/village-door-access.md`,
      },
    ],
  };
};

export const renderMarkdownDocument = (
  pathname: string,
  origin: string
): { body: string; status: 200 | 404 } => {
  const base = normalizeSiteOrigin(origin);
  const normalized =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname || "/";

  if (normalized === "/" || normalized === "/index.md") {
    return {
      body: [
        `# ${SITE_TITLE}`,
        "",
        SITE_DESCRIPTION,
        "",
        "## Cómo obtener el código de la puerta",
        "",
        "1. Abre la página principal y selecciona la ubicación activa (puerta municipal).",
        "2. Escribe tu nombre y apellidos y envía el formulario **Registrar visita**.",
        "3. Al registrarse la visita se muestra el código vigente de cuatro cifras para esa ubicación.",
        "",
        "## Privacidad y conservación (RGPD)",
        "",
        `El nombre del visitante se utiliza únicamente para el registro de acceso municipal y se borra automáticamente a los ${VISIT_RETENTION_DAYS} días. Responsable: Ayuntamiento de Aldearrodrigo.`,
        "",
        "## Enlaces útiles",
        "",
        `- [Acerca de](${base}/about)`,
        `- [Contacto](${base}/contact)`,
        `- [Privacidad](${base}/privacy)`,
        `- [Guía para agentes (llms.txt)](${base}/llms.txt)`,
        `- [Mapa del sitio (sitemap.xml)](${base}/sitemap.xml)`,
        "",
      ].join("\n"),
      status: 200,
    };
  }

  if (normalized === "/about") {
    return {
      body: [
        "# Acerca de Acceso",
        "",
        "Acceso es una aplicación municipal de código abierto para gestionar la entrada a instalaciones locales del Ayuntamiento de Aldearrodrigo mediante un registro sencillo de visitas.",
        "",
        "## Cómo funciona",
        "",
        "- **Visitantes:** eligen la ubicación en la página principal, registran su nombre y apellidos y reciben el código vigente de cuatro cifras de esa puerta.",
        "- **Gestión municipal:** el personal autorizado entra en `/login` con la contraseña compartida para añadir ubicaciones, descargar pegatinas QR, rotar códigos y consultar el historial.",
        `- **Conservación limitada:** los nombres del registro se eliminan automáticamente pasados ${VISIT_RETENTION_DAYS} días, conservando solo el conteo anónimo total por ubicación.`,
        "",
        `- [Volver al registro](${base}/)`,
        `- [Privacidad](${base}/privacy)`,
        `- [Contacto](${base}/contact)`,
        `- [llms.txt](${base}/llms.txt)`,
        "",
      ].join("\n"),
      status: 200,
    };
  }

  if (normalized === "/contact") {
    return {
      body: [
        "# Contacto e incidencias",
        "",
        "El servicio de códigos de puerta está gestionado por el **Ayuntamiento de Aldearrodrigo** (Salamanca, España).",
        "",
        "## Cuándo avisar al ayuntamiento",
        "",
        "- Si el código mostrado no abre la puerta o la ubicación aparece como no disponible.",
        "- Si necesitas ejercer tus derechos de acceso, rectificación o supresión sobre el registro de visitas conforme al RGPD.",
        "- Si necesitas solicitar la contraseña de gestión municipal como operador autorizado.",
        "",
        "## Código fuente e incidencias técnicas",
        "",
        `El software es código abierto bajo licencia MIT en [GitHub](${REPO_URL}).`,
        "",
        `- [Volver al registro](${base}/)`,
        `- [Privacidad](${base}/privacy)`,
        `- [llms.txt](${base}/llms.txt)`,
        "",
      ].join("\n"),
      status: 200,
    };
  }

  if (normalized === "/privacy") {
    return {
      body: [
        "# Privacidad y conservación de visitas",
        "",
        "**Responsable del tratamiento:** Ayuntamiento de Aldearrodrigo (Salamanca, España).",
        "",
        "## Qué datos se registran",
        "",
        "Cuando un visitante solicita el código de una puerta se guardan únicamente su nombre y apellidos, la ubicación seleccionada, la fecha y hora de la visita y el código mostrado en ese momento.",
        "",
        "## Plazo de conservación (90 días)",
        "",
        `Todas las filas de visitas con datos personales se eliminan automáticamente al superar ${VISIT_RETENTION_DAYS} días. El barrido se ejecuta al abrir la portada, al entrar en gestión y al registrar nuevas visitas. Únicamente se conserva el contador agregado anónimo de visitas totales por ubicación y el historial de códigos de puerta.`,
        "",
        "## Cookies y analítica",
        "",
        "La página pública de visitantes no requiere cuenta personal ni inicio de sesión de terceros. La cookie de sesión se utiliza exclusivamente para la zona de gestión municipal (`/admin`).",
        "",
        `- [Volver al registro](${base}/)`,
        `- [Contacto](${base}/contact)`,
        `- [llms.txt](${base}/llms.txt)`,
        "",
      ].join("\n"),
      status: 200,
    };
  }

  if (normalized === "/login") {
    return {
      body: [
        "# Acceso de gestión municipal",
        "",
        "Esta ruta requiere la contraseña compartida del Ayuntamiento de Aldearrodrigo para entrar en `/admin`, consultar el registro de visitas y rotar los códigos de acceso.",
        "",
        `- [Volver al registro público](${base}/)`,
        `- [llms.txt](${base}/llms.txt)`,
        "",
      ].join("\n"),
      status: 200,
    };
  }

  return {
    body: [
      "# Página no encontrada (404)",
      "",
      `La ruta solicitada (\`${normalized}\`) no existe en ${SITE_NAME}.`,
      "",
      "## Rutas disponibles",
      "",
      `- [Página principal](${base}/)`,
      `- [Acerca de](${base}/about)`,
      `- [Contacto](${base}/contact)`,
      `- [Privacidad](${base}/privacy)`,
      `- [Guía para agentes (llms.txt)](${base}/llms.txt)`,
      `- [Mapa del sitio (sitemap.xml)](${base}/sitemap.xml)`,
      "",
    ].join("\n"),
    status: 404,
  };
};
