import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  StoreIcon,
  Trash2Icon,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Label,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadOrden,
  TableHeader,
  TableRow,
} from '@/shared/components/ui';
import { ConfirmarBorrado } from '@/shared/components/feedback';
import { Encabezado, EstadoTabla } from '@/shared/components/layout';
import { useOrden } from '@/shared/hooks';
import { formatoNumero } from '@/shared/lib/formato';
import { biTradeApi, type PuntoVenta, type PuntoVentaPayload } from '../api';
import { useFuente } from '../fuente';
import { usePuedeEditar } from '../permisos';
import { useBiTradeMutation, useOpciones, usePuntosVenta } from '../hooks';
import { CampoSelect } from '../components/CampoSelect';
import { BotonesExcel } from '../components/BotonesExcel';

/** Si el canal dice qué puntos tienen asesor. Por ahora, solo Claro. */
const conAsesor = (canal: string) => canal === 'claro';

export default function PuntosVentaPage() {
  const fuente = useFuente();
  // Sin permiso de edición, la tabla se ve pero sin crear, importar, editar ni borrar.
  const puedeEditar = usePuedeEditar('puntos-venta');
  const recursos = fuente.recursos ?? biTradeApi;
  const [buscar, setBuscar] = useState('');
  const { data: puntos = [], isLoading } = usePuntosVenta({ search: buscar || undefined });
  const [editando, setEditando] = useState<PuntoVenta | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [vaciarAbierto, setVaciarAbierto] = useState(false);
  const [porBorrar, setPorBorrar] = useState<PuntoVenta | null>(null);
  const { ordenadas, cabecera } = useOrden(puntos, {
    codigo: (p) => p.idPuntoVenta,
    nombre: (p) => p.nombrePdv,
    regional: (p) => p.regional,
    materiales: (p) => p.materiales,
    categoria: (p) => p.categoria,
    asesor: (p) => p.asesorPdv,
    ventas: (p) => p.ventasCount,
  });

  const eliminar = useBiTradeMutation(
    (id: string) => recursos.puntosVenta.remove(id),
    'Punto de venta eliminado',
  );
  const vaciar = useBiTradeMutation(
    () => recursos.puntosVenta.removeAll(),
    (datos) => datos.message,
  );

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Puntos de venta"
        descripcion="El código lo define el negocio: es la llave con la que llegan los datos."
      >
        <Button variant="outline" render={<Link to={fuente.base} />}>
          <ArrowLeftIcon data-icon="inline-start" />
          Tablero
        </Button>
        {puedeEditar && (
          <Button
            onClick={() => {
              setEditando(null);
              setAbierto(true);
            }}
          >
            <PlusIcon data-icon="inline-start" />
            Nuevo punto de venta
          </Button>
        )}
        <BotonesExcel
          recurso="puntosVenta"
          // HC y Falabella exportan su catálogo, con la misma búsqueda que la tabla.
          filtrosExport={fuente.exportaPuntosVenta ? { search: buscar || undefined } : undefined}
        />
        {puedeEditar && (
          <Button
            variant="destructive"
            disabled={puntos.length === 0 || vaciar.isPending}
            onClick={() => setVaciarAbierto(true)}
          >
            <Trash2Icon data-icon="inline-start" />
            Eliminar todo
          </Button>
        )}
      </Encabezado>

      <div className="relative max-w-md">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Buscar por código o nombre…"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
      </div>

      <Card className="py-0">
        <EstadoTabla
          cargando={isLoading}
          vacio={puntos.length === 0}
          icono={<StoreIcon />}
          titulo="Sin puntos de venta"
          descripcion="Crea el primero para poder registrar ventas."
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHeadOrden {...cabecera('codigo')}>Código</TableHeadOrden>
                <TableHeadOrden {...cabecera('nombre')}>Nombre</TableHeadOrden>
                <TableHeadOrden {...cabecera('regional')}>Regional</TableHeadOrden>
                <TableHeadOrden {...cabecera('materiales')} className="hidden md:table-cell">
                  Materiales
                </TableHeadOrden>
                {fuente.catalogoHc && (
                  <TableHeadOrden {...cabecera('categoria')}>Categoría</TableHeadOrden>
                )}
                {conAsesor(fuente.canal) && (
                  <TableHeadOrden {...cabecera('asesor')}>Asesor</TableHeadOrden>
                )}
                <TableHeadOrden {...cabecera('ventas')}>Ventas</TableHeadOrden>
                {puedeEditar && <TableHead className="text-right">Acciones</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordenadas.map((punto) => (
                <TableRow key={punto.idPuntoVenta}>
                  <TableCell className="font-medium">{punto.idPuntoVenta}</TableCell>
                  <TableCell>{punto.nombrePdv}</TableCell>
                  <TableCell>
                    {punto.regional ? (
                      <Badge variant="secondary">{punto.regional}</Badge>
                    ) : (
                      <span className="text-muted-foreground">Sin dato</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {punto.materiales ?? 'Sin dato'}
                  </TableCell>
                  {fuente.catalogoHc && (
                    <TableCell>
                      {punto.categoria ? (
                        <Badge variant="outline">{punto.categoria}</Badge>
                      ) : (
                        <span className="text-muted-foreground">Sin dato</span>
                      )}
                    </TableCell>
                  )}
                  {conAsesor(fuente.canal) && (
                    <TableCell>
                      {punto.asesorPdv ? (
                        <Badge variant="secondary">Sí</Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          No
                        </Badge>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="tabular-nums">{formatoNumero(punto.ventasCount)}</TableCell>
                  {puedeEditar && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Editar"
                          onClick={() => {
                            setEditando(punto);
                            setAbierto(true);
                          }}
                        >
                          <PencilIcon />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Eliminar"
                          onClick={() => setPorBorrar(punto)}
                        >
                          <Trash2Icon />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </EstadoTabla>
      </Card>

      <p className="text-xs text-muted-foreground">
        {puntos.length} punto{puntos.length === 1 ? '' : 's'} de venta
      </p>

      <PuntoVentaDialog abierto={abierto} onOpenChange={setAbierto} punto={editando} />

      <ConfirmarBorrado
        abierto={vaciarAbierto}
        onOpenChange={setVaciarAbierto}
        titulo="¿Eliminar TODOS los registros?"
        descripcion="Se borrarán todos los puntos de venta. Solo es posible si ninguno tiene ventas, inventario ni metas asociadas. Esta acción no se puede deshacer."
        onConfirmar={() => {
          vaciar.mutate(undefined);
          setVaciarAbierto(false);
        }}
      />

      <ConfirmarBorrado
        abierto={!!porBorrar}
        onOpenChange={(v) => !v && setPorBorrar(null)}
        titulo="¿Eliminar el punto de venta?"
        descripcion={`«${porBorrar?.nombrePdv}» solo se puede eliminar si no tiene ventas registradas.`}
        onConfirmar={() => {
          if (porBorrar) eliminar.mutate(porBorrar.idPuntoVenta);
          setPorBorrar(null);
        }}
      />
    </div>
  );
}

const VACIO: PuntoVentaPayload = {
  idPuntoVenta: '',
  nombrePdv: '',
  regional: null,
  materiales: null,
};

function PuntoVentaDialog({
  abierto,
  onOpenChange,
  punto,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  punto: PuntoVenta | null;
}) {
  const editando = !!punto;
  const fuente = useFuente();
  const recursos = fuente.recursos ?? biTradeApi;
  const catalogoHc = !!fuente.catalogoHc;
  const asesor = conAsesor(fuente.canal);
  const { data: opciones } = useOpciones();
  const [datos, setDatos] = useState<PuntoVentaPayload>(VACIO);

  const guardar = useBiTradeMutation(
    (payload: Partial<PuntoVentaPayload>) =>
      editando
        ? recursos.puntosVenta.update(punto.idPuntoVenta, payload)
        : recursos.puntosVenta.create(payload),
    editando ? 'Punto de venta actualizado' : 'Punto de venta creado',
  );

  useEffect(() => {
    if (!abierto) return;
    setDatos(
      punto
        ? {
            idPuntoVenta: punto.idPuntoVenta,
            nombrePdv: punto.nombrePdv,
            regional: punto.regional,
            materiales: punto.materiales,
            ...(catalogoHc && { categoria: punto.categoria ?? null }),
            ...(asesor && { asesorPdv: punto.asesorPdv ?? true }),
          }
        : catalogoHc
          ? { ...VACIO, categoria: null }
          : asesor
            ? { ...VACIO, asesorPdv: true }
            : VACIO,
    );
  }, [abierto, punto, catalogoHc, asesor]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    // Al editar no se manda la PK: el código de un punto no se cambia.
    const { idPuntoVenta, ...resto } = datos;
    guardar.mutate(editando ? resto : { idPuntoVenta, ...resto }, {
      onSuccess: () => onOpenChange(false),
    });
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar punto de venta' : 'Nuevo punto de venta'}</DialogTitle>
          <DialogDescription>
            {catalogoHc ? 'Regional, materiales y categoría' : 'Regional y materiales'} pueden
            quedar vacíos si todavía no se conocen.
          </DialogDescription>
        </DialogHeader>

        <form id="pdv-form" onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="pdv-codigo">Código</FieldLabel>
              <Input
                id="pdv-codigo"
                maxLength={60}
                placeholder="PDV-001"
                value={datos.idPuntoVenta}
                onChange={(e) => setDatos({ ...datos, idPuntoVenta: e.target.value })}
                disabled={editando}
                required
              />
              <FieldDescription>
                {editando
                  ? 'El código identifica al punto y no se puede cambiar.'
                  : 'Hasta 60 caracteres. Debe ser único.'}
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="pdv-nombre">Nombre</FieldLabel>
              <Input
                id="pdv-nombre"
                maxLength={100}
                value={datos.nombrePdv}
                onChange={(e) => setDatos({ ...datos, nombrePdv: e.target.value })}
                required
              />
            </Field>

            <CampoSelect
              id="pdv-regional"
              label="Regional"
              placeholder="Sin dato"
              className="w-full"
              value={datos.regional ?? ''}
              onChange={(v) =>
                setDatos({ ...datos, regional: (v || null) as PuntoVentaPayload['regional'] })
              }
              opciones={(opciones?.regionales ?? []).map((r) => ({
                value: r.value,
                label: r.label,
              }))}
            />

            <CampoSelect
              id="pdv-materiales"
              label="Materiales"
              placeholder="Sin dato"
              className="w-full"
              value={datos.materiales ?? ''}
              onChange={(v) =>
                setDatos({ ...datos, materiales: (v || null) as PuntoVentaPayload['materiales'] })
              }
              opciones={(opciones?.materiales ?? []).map((m) => ({
                value: m.value,
                label: m.label,
              }))}
            />

            {catalogoHc && (
              <CampoSelect
                id="pdv-categoria"
                label="Categoría"
                placeholder="Sin dato"
                className="w-full"
                value={datos.categoria ?? ''}
                onChange={(v) =>
                  setDatos({ ...datos, categoria: (v || null) as PuntoVentaPayload['categoria'] })
                }
                opciones={opciones?.categorias ?? []}
              />
            )}

            {asesor && (
              <div className="flex items-center gap-3">
                <Switch
                  id="pdv-asesor"
                  checked={datos.asesorPdv ?? true}
                  onCheckedChange={(asesorPdv) => setDatos({ ...datos, asesorPdv })}
                />
                <Label htmlFor="pdv-asesor" className="flex flex-col items-start gap-0.5">
                  Tiene asesor
                  <span className="text-xs font-normal text-muted-foreground">
                    Apágalo si el punto de venta no tiene asesor.
                  </span>
                </Label>
              </div>
            )}
          </FieldGroup>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="pdv-form" disabled={guardar.isPending}>
            {guardar.isPending && <Spinner data-icon="inline-start" />}
            {editando ? 'Guardar' : 'Crear'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
