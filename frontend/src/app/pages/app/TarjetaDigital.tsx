import { useState } from 'react';
import { AtSignIcon, DownloadIcon, PhoneIcon, Share2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { urlFotoDe, useAuth } from '@/core/auth';
import type { User } from '@/core/auth/types';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '@/shared/components/ui';
import { Cuadricula } from '@/app/layouts/Marca';

/**
 * «Mi tarjeta»: la tarjeta de contacto de la persona, para descargarla como
 * contacto (.vcf, la abre cualquier celular o Outlook) o compartirla desde el
 * celular. Se carga solo al abrirla: no pesa en el perfil.
 */
export default function TarjetaDigital() {
  const { user } = useAuth();
  const [preparando, setPreparando] = useState<'descargar' | 'compartir' | null>(null);
  if (!user) return null;

  const nombreArchivo = `${user.fullName.replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'contacto'}.vcf`;
  const puedeCompartir = typeof navigator !== 'undefined' && 'share' in navigator;

  const descargar = async () => {
    setPreparando('descargar');
    try {
      const archivo = await armarArchivo(user, nombreArchivo);
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = nombreArchivo;
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setPreparando(null);
    }
  };

  const compartir = async () => {
    setPreparando('compartir');
    try {
      const archivo = await armarArchivo(user, nombreArchivo);
      const datos: ShareData = navigator.canShare?.({ files: [archivo] })
        ? { files: [archivo], title: user.fullName }
        : { title: user.fullName, text: textoPlano(user) };
      await navigator.share(datos);
    } catch (error) {
      // Cerrar el panel de compartir no es un error.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast.error('No se pudo compartir. Descarga el contacto y envíalo.');
      }
    } finally {
      setPreparando(null);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Mi tarjeta</DialogTitle>
        <DialogDescription>
          Tu contacto de Supli, listo para guardar en el celular o compartir.
        </DialogDescription>
      </DialogHeader>

      {/* La tarjeta: azul noche con la luz de la marca, como el inicio. */}
      <div className="relative isolate overflow-hidden rounded-2xl bg-[#0a0818] p-5 text-white ring-1 ring-white/10">
        <Cuadricula invertida />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-16 -right-10 -z-10 size-48 rounded-full bg-[#3b6dff]/40 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-20 -left-10 -z-10 size-48 rounded-full bg-[#a66bff]/35 blur-3xl"
        />
        <div className="flex items-center gap-4">
          <span className="shrink-0 rounded-full bg-brand-gradient p-0.5">
            <Avatar className="size-16 ring-2 ring-[#0a0818]">
              <AvatarImage src={urlFotoDe(user)} alt="" />
              <AvatarFallback className="bg-[#14102e] text-xl font-bold text-white">
                {user.firstName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-heading text-lg font-semibold">{user.fullName}</span>
            <span className="truncate text-sm text-white/70">
              {user.position || 'Sin cargo registrado'}
            </span>
            {user.area && <span className="truncate text-xs text-[#83e6ff]">{user.area}</span>}
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-1.5 text-sm text-white/85">
          <span className="flex min-w-0 items-center gap-2">
            <AtSignIcon className="size-4 shrink-0 text-[#a66bff]" />
            <span className="truncate">{user.email}</span>
          </span>
          {user.phone && (
            <span className="flex items-center gap-2">
              <PhoneIcon className="size-4 shrink-0 text-[#a66bff]" />
              {user.phone}
            </span>
          )}
        </div>
        <span className="absolute right-5 bottom-4 font-heading text-xs font-semibold tracking-wider text-white/40 uppercase">
          {user.organizacion || 'Supli'}
        </span>
      </div>

      <DialogFooter className="gap-2 sm:justify-between">
        {puedeCompartir ? (
          <Button variant="outline" onClick={() => void compartir()} disabled={!!preparando}>
            {preparando === 'compartir' ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Share2Icon data-icon="inline-start" />
            )}
            Compartir
          </Button>
        ) : (
          <span />
        )}
        <Button onClick={() => void descargar()} disabled={!!preparando}>
          {preparando === 'descargar' ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <DownloadIcon data-icon="inline-start" />
          )}
          Descargar contacto
        </Button>
      </DialogFooter>
    </>
  );
}

/** Escapa un valor para vCard: barras, comas, punto y coma y saltos. */
const escapar = (valor: string) =>
  valor
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

/** El contacto en vCard 3.0, con la foto si se puede traer. */
async function armarArchivo(user: User, nombre: string): Promise<File> {
  const foto = await fotoEnBase64(urlFotoDe(user));
  const lineas = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${escapar(user.lastName)};${escapar(user.firstName)};;;`,
    `FN:${escapar(user.fullName)}`,
    `ORG:${escapar(user.organizacion || 'Supli')}${user.area ? `;${escapar(user.area)}` : ''}`,
    user.position && `TITLE:${escapar(user.position)}`,
    `EMAIL;TYPE=INTERNET,WORK:${user.email}`,
    user.phone && `TEL;TYPE=CELL:${escapar(user.phone)}`,
    foto && `PHOTO;ENCODING=b;TYPE=JPEG:${foto}`,
    'END:VCARD',
  ].filter(Boolean);
  return new File([`${lineas.join('\r\n')}\r\n`], nombre, { type: 'text/vcard' });
}

/** La foto en base64 para el contacto. Si no se puede (red, permisos), va sin ella. */
async function fotoEnBase64(url: string | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const respuesta = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!respuesta.ok) return null;
    const blob = await respuesta.blob();
    if (!blob.type.includes('jpeg') && !blob.type.includes('jpg')) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binario = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binario);
  } catch {
    return null;
  }
}

function textoPlano(user: User) {
  return [user.fullName, user.position, user.area, user.email, user.phone]
    .filter(Boolean)
    .join('\n');
}
