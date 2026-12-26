import { createFileRoute, Link } from "@tanstack/react-router";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { VISIT_RETENTION_DAYS } from "@/lib/access.rules";

const PrivacyPage = () => (
  <main className="stagger-in flex flex-1 flex-col gap-5">
    <Card>
      <CardHeader>
        <h1 className="font-display text-xl leading-snug font-medium">
          Privacidad y conservación de visitas
        </h1>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
          <p>
            El responsable del tratamiento de los datos recogidos en este
            servicio es el Ayuntamiento de Aldearrodrigo (Salamanca, España). El
            nombre y los apellidos introducidos al solicitar un código se
            emplean exclusivamente para llevar el registro de acceso a las
            instalaciones municipales.
          </p>
          <section className="flex flex-col gap-1.5">
            <h2 className="font-display text-base font-medium text-fg">
              Datos registrados y plazo de borrado
            </h2>
            <p>
              Cada visita guarda el nombre facilitado, la ubicación
              seleccionada, la fecha y hora y el código mostrado en ese momento.
              Todas las filas de visitas con nombres personales se eliminan
              automáticamente al cumplir {VISIT_RETENTION_DAYS} días. Este
              barrido se ejecuta al abrir la página principal, al abrir la
              gestión municipal y al registrar nuevas visitas.
            </p>
            <p>
              Tras el borrado de los datos personales únicamente se conserva el
              contador agregado anónimo de visitas totales de cada ubicación y
              el historial de códigos de puerta.
            </p>
          </section>
          <section className="flex flex-col gap-1.5">
            <h2 className="font-display text-base font-medium text-fg">
              Cookies y sesiones
            </h2>
            <p>
              La página pública de visitantes no crea cuentas de usuario ni
              utiliza inicios de sesión de terceros. La cookie de sesión se
              establece únicamente cuando el personal autorizado inicia sesión
              en la zona de gestión municipal.
            </p>
          </section>
        </div>
      </CardContent>
    </Card>
    <p className="text-center text-xs text-muted-foreground">
      <Link className="underline-offset-2 hover:underline" to="/">
        Volver al código
      </Link>
    </p>
  </main>
);

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [{ title: "Privacidad — Acceso" }],
  }),
  component: PrivacyPage,
});
