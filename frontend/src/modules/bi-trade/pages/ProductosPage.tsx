import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftIcon,
  CalendarRangeIcon,
  PackageIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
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
import { formatoMoneda, formatoNumero } from '@/shared/lib/formato';
import { biTradeApi, type Producto, type ProductoPayload } from '../api';
import { useFuente } from '../fuente';
import { usePuedeEditar } from '../permisos';
import { BotonesExcel } from '../components/BotonesExcel';
import { CampoSelect } from '../components/CampoSelect';
import { MarcasDialog } from '../components/MarcasDialog';
import { BotonPlantillaSinPrecio } from '../components/PlantillaSinPrecio';
import { useBiTradeMutation, useMarcas, useProductos } from '../hooks';

const PRECIO_MAXIMO = 100_000_000;

/**
 * Solo Claro tiene «Cuenta ventas»: qué productos dejan entrar sus ventas al
 * importar. Es un filtro al cargar, no al mostrar: lo ya cargado se queda.
 */
const conCuentaVentas = (canal: string) => canal === 'claro';

/**
 * El interruptor de «Cuenta ventas» en la tabla: se cambia ahí mismo, sin abrir
 * el formulario, porque es lo que se revisa cada mes. Un producto del plan
 * Belkin lo dice: sus ventas entran siempre, esté como esté.
 */
function InterruptorCuentaVentas({
  producto,
  puedeEditar,
}: {
  producto: Producto;
  puedeEditar: boolean;
}) {
  const fuente = useFuente();
  const recursos = fuente.recursos ?? biTradeApi;
  const cambiar = useBiTradeMutation(
    (cuentaVentas: boolean) => recursos.productos.update(producto.idProducto, { cuentaVentas }),
    (actualizado) =>
      actualizado.cuentaVentas
        ? `«${producto.nombreProducto}» cuenta ventas`
        : `«${producto.nombreProducto}» ya no carga ventas nuevas`,
  );
  const id = `cuenta-${producto.idProducto}`;
  return (
    <div className="flex items-center gap-2">
      {puedeEditar ? (
        <Switch
          id={id}
          size="sm"
          checked={producto.cuentaVentas ?? true}
          disabled={cambiar.isPending}
          onCheckedChange={(valor) => cambiar.mutate(valor)}
          aria-label={`Cuenta ventas: ${producto.nombreProducto}`}
        />
      ) : (
        <Badge variant={producto.cuentaVentas ? 'secondary' : 'outline'}>
          {producto.cuentaVentas ? 'Sí' : 'No'}
        </Badge>
      )}
      {producto.delPlanBelkin && (
        <span className="text-xs text-muted-foreground" title="Plan Recomiéndame Belkin">
          Plan Belkin: entra siempre
        </span>
      )}
    </div>
  );
}

export default function ProductosPage() {
  const fuente = useFuente();
  // Sin permiso de edición, la tabla se ve pero sin crear, importar, editar ni borrar.
  const puedeEditar = usePuedeEditar('productos');
  const recursos = fuente.recursos ?? biTradeApi;
  const cuentaVentas = conCuentaVentas(fuente.canal);
  const [buscar, setBuscar] = useState('');
  const { data: productos = [], isLoading } = useProductos({ search: buscar || undefined });
  const [editando, setEditando] = useState<Producto | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [vaciarAbierto, setVaciarAbierto] = useState(false);
  const [porBorrar, setPorBorrar] = useState<Producto | null>(null);
  const { ordenadas, cabecera } = useOrden(productos, {
    codigo: (p) => p.idProducto,
    ean: (p) => p.ean,
    sku: (p) => p.skuColtrade,
    producto: (p) => p.nombreProducto,
    marca: (p) => p.marca,
    precioHoy: (p) => p.precioHoy,
    precioCanal: (p) => p.precioVentaClaro,
    puntaje: (p) => p.puntaje,
    ventas: (p) => p.ventasCount,
    cuentaVentas: (p) => p.cuentaVentas,
  });

  const eliminar = useBiTradeMutation(
    (id: string) => recursos.productos.remove(id),
    'Producto eliminado',
  );
  const vaciar = useBiTradeMutation(
    () => recursos.productos.removeAll(),
    (datos) => datos.message,
  );

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Productos"
        descripcion={`Catálogo con su precio en ${fuente.nombreCanal} y en Coltrade.`}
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
            Nuevo producto
          </Button>
        )}
        <BotonesExcel
          recurso="productos"
          // Solo HC exporta su catálogo; con la misma búsqueda que la tabla.
          filtrosExport={fuente.catalogoHc ? { search: buscar || undefined } : undefined}
        />
        {/* HC: los productos creados desde el inventario quedan en 0; aquí se les pone precio. */}
        {fuente.importarHc && (
          <BotonPlantillaSinPrecio descargar={fuente.importarHc.plantillaSinPrecio} />
        )}
        <Button variant="outline" render={<Link to={`${fuente.base}/precios`} />}>
          <CalendarRangeIcon data-icon="inline-start" />
          Precios por periodo
        </Button>
        <MarcasDialog />
        {puedeEditar && (
          <Button
            variant="destructive"
            disabled={productos.length === 0 || vaciar.isPending}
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
          placeholder={
            fuente.catalogoHc
              ? 'Buscar por código, EAN, SKU, nombre o marca…'
              : 'Buscar por código, nombre o marca…'
          }
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
      </div>

      <Card className="py-0">
        <EstadoTabla
          cargando={isLoading}
          vacio={productos.length === 0}
          icono={<PackageIcon />}
          titulo="Sin productos"
          descripcion="Carga el catálogo para poder registrar ventas."
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHeadOrden {...cabecera('codigo')}>Código</TableHeadOrden>
                {fuente.catalogoHc && (
                  <>
                    <TableHeadOrden {...cabecera('ean')} className="hidden xl:table-cell">
                      EAN
                    </TableHeadOrden>
                    <TableHeadOrden {...cabecera('sku')} className="hidden lg:table-cell">
                      SKU Coltrade
                    </TableHeadOrden>
                  </>
                )}
                <TableHeadOrden {...cabecera('producto')}>Producto</TableHeadOrden>
                <TableHeadOrden {...cabecera('marca')}>Marca</TableHeadOrden>
                <TableHeadOrden {...cabecera('precioHoy')}>Precio Coltrade hoy</TableHeadOrden>
                <TableHeadOrden {...cabecera('precioCanal')} className="hidden lg:table-cell">
                  Precio {fuente.nombreCanal}
                </TableHeadOrden>
                {fuente.conPuntos && (
                  <TableHeadOrden {...cabecera('puntaje')} className="hidden md:table-cell">
                    Puntaje
                  </TableHeadOrden>
                )}
                <TableHeadOrden {...cabecera('ventas')} className="hidden md:table-cell">
                  Ventas
                </TableHeadOrden>
                {cuentaVentas && (
                  <TableHeadOrden {...cabecera('cuentaVentas')}>Cuenta ventas</TableHeadOrden>
                )}
                {puedeEditar && <TableHead className="text-right">Acciones</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordenadas.map((producto) => (
                <TableRow key={producto.idProducto}>
                  <TableCell className="font-medium">{producto.idProducto}</TableCell>
                  {fuente.catalogoHc && (
                    <>
                      <TableCell className="hidden tabular-nums text-muted-foreground xl:table-cell">
                        {producto.ean ?? '—'}
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">
                        {producto.skuColtrade ?? '—'}
                      </TableCell>
                    </>
                  )}
                  <TableCell>{producto.nombreProducto}</TableCell>
                  <TableCell>
                    {producto.marca ? (
                      <Badge variant="secondary">{producto.marca}</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatoMoneda(producto.precioHoy)}
                    {producto.preciosCount > 0 && (
                      <span className="block text-xs text-muted-foreground">
                        Base {formatoMoneda(producto.precioVentaColtrade)} ·{' '}
                        {formatoNumero(producto.preciosCount)} periodo
                        {producto.preciosCount === 1 ? '' : 's'}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="hidden tabular-nums text-muted-foreground lg:table-cell">
                    {formatoMoneda(producto.precioVentaClaro)}
                  </TableCell>
                  {fuente.conPuntos && (
                    <TableCell className="hidden tabular-nums text-muted-foreground md:table-cell">
                      {producto.puntaje ?? '—'}
                    </TableCell>
                  )}
                  <TableCell className="hidden tabular-nums md:table-cell">
                    {formatoNumero(producto.ventasCount)}
                  </TableCell>
                  {cuentaVentas && (
                    <TableCell>
                      <InterruptorCuentaVentas producto={producto} puedeEditar={puedeEditar} />
                    </TableCell>
                  )}
                  {puedeEditar && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Precios por periodo de ${producto.nombreProducto}`}
                          render={
                            <Link
                              to={`${fuente.base}/precios?producto=${encodeURIComponent(producto.idProducto)}`}
                            />
                          }
                        >
                          <CalendarRangeIcon />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Editar"
                          onClick={() => {
                            setEditando(producto);
                            setAbierto(true);
                          }}
                        >
                          <PencilIcon />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Eliminar"
                          onClick={() => setPorBorrar(producto)}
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
        {productos.length} producto{productos.length === 1 ? '' : 's'}
        {cuentaVentas &&
          ` · ${productos.filter((p) => p.cuentaVentas).length} cuentan ventas. Apagar el ` +
            'interruptor deja por fuera las ventas nuevas al importar; lo ya cargado no cambia.'}
      </p>

      <ProductoDialog abierto={abierto} onOpenChange={setAbierto} producto={editando} />

      <ConfirmarBorrado
        abierto={vaciarAbierto}
        onOpenChange={setVaciarAbierto}
        titulo="¿Eliminar TODOS los registros?"
        descripcion="Se borrará el catálogo completo. Solo es posible si ningún producto tiene ventas, inventario ni metas asociadas. Esta acción no se puede deshacer."
        onConfirmar={() => {
          vaciar.mutate(undefined);
          setVaciarAbierto(false);
        }}
      />

      <ConfirmarBorrado
        abierto={!!porBorrar}
        onOpenChange={(v) => !v && setPorBorrar(null)}
        titulo="¿Eliminar el producto?"
        descripcion={`«${porBorrar?.nombreProducto}» solo se puede eliminar si no tiene ventas registradas.`}
        onConfirmar={() => {
          if (porBorrar) eliminar.mutate(porBorrar.idProducto);
          setPorBorrar(null);
        }}
      />
    </div>
  );
}

const VACIO: ProductoPayload = {
  idProducto: '',
  nombreProducto: '',
  marca: '',
  precioVentaClaro: 0,
  precioVentaColtrade: 0,
  puntaje: null,
};

/** Homecenter arranca sin precios: pueden quedar sin dato. */
const VACIO_HC: ProductoPayload = {
  ...VACIO,
  ean: '',
  skuColtrade: '',
  precioVentaClaro: null,
  precioVentaColtrade: null,
};

/** Un campo numérico vacío es «sin dato», no cero. */
const numeroONulo = (texto: string) => (texto === '' ? null : Number(texto));

function ProductoDialog({
  abierto,
  onOpenChange,
  producto,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  producto: Producto | null;
}) {
  const editando = !!producto;
  const fuente = useFuente();
  const recursos = fuente.recursos ?? biTradeApi;
  const [datos, setDatos] = useState<ProductoPayload>(VACIO);
  const catalogoHc = !!fuente.catalogoHc;
  const cuentaVentas = conCuentaVentas(fuente.canal);
  const { data: marcas = [] } = useMarcas();

  const guardar = useBiTradeMutation(
    (payload: Partial<ProductoPayload>) =>
      editando
        ? recursos.productos.update(producto.idProducto, payload)
        : recursos.productos.create(payload),
    editando ? 'Producto actualizado' : 'Producto creado',
  );

  useEffect(() => {
    if (!abierto) return;
    setDatos(
      producto
        ? {
            idProducto: producto.idProducto,
            ...(catalogoHc && {
              ean: producto.ean ?? '',
              skuColtrade: producto.skuColtrade ?? '',
            }),
            nombreProducto: producto.nombreProducto,
            marca: producto.marca ?? '',
            precioVentaClaro: producto.precioVentaClaro,
            precioVentaColtrade: producto.precioVentaColtrade,
            puntaje: producto.puntaje,
            ...(cuentaVentas && { cuentaVentas: producto.cuentaVentas ?? true }),
          }
        : catalogoHc
          ? VACIO_HC
          : cuentaVentas
            ? { ...VACIO, cuentaVentas: true }
            : VACIO,
    );
  }, [abierto, producto, catalogoHc, cuentaVentas]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const { idProducto, puntaje, ...sinPuntaje } = datos;
    // Los canales sin puntos no tienen puntaje: ni se muestra ni se manda. El
    // EAN y el SKU solo están en `datos` en Homecenter, así que solo allí viajan.
    const resto = fuente.conPuntos ? { ...sinPuntaje, puntaje } : sinPuntaje;
    guardar.mutate(editando ? resto : { idProducto, ...resto }, {
      onSuccess: () => onOpenChange(false),
    });
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar producto' : 'Nuevo producto'}</DialogTitle>
          <DialogDescription>
            {catalogoHc && 'Solo el código y el nombre son obligatorios. '}
            Los precios van en pesos, sin decimales y hasta {formatoMoneda(PRECIO_MAXIMO)}.
          </DialogDescription>
        </DialogHeader>

        <form id="producto-form" onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="prod-codigo">Código</FieldLabel>
              <Input
                id="prod-codigo"
                maxLength={60}
                placeholder="SKU-1001"
                value={datos.idProducto}
                onChange={(e) => setDatos({ ...datos, idProducto: e.target.value })}
                disabled={editando}
                required
              />
              <FieldDescription>
                {editando
                  ? 'El código identifica al producto y no se puede cambiar.'
                  : 'Hasta 60 caracteres. Debe ser único.'}
              </FieldDescription>
            </Field>

            {catalogoHc && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="prod-ean">EAN</FieldLabel>
                  <Input
                    id="prod-ean"
                    maxLength={60}
                    inputMode="numeric"
                    placeholder="7701234567890"
                    value={datos.ean ?? ''}
                    onChange={(e) => setDatos({ ...datos, ean: e.target.value })}
                  />
                  <FieldDescription>Opcional.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="prod-sku">SKU Coltrade</FieldLabel>
                  <Input
                    id="prod-sku"
                    maxLength={60}
                    value={datos.skuColtrade ?? ''}
                    onChange={(e) => setDatos({ ...datos, skuColtrade: e.target.value })}
                  />
                  <FieldDescription>Opcional.</FieldDescription>
                </Field>
              </div>
            )}

            <Field>
              <FieldLabel htmlFor="prod-nombre">Nombre</FieldLabel>
              <Input
                id="prod-nombre"
                maxLength={60}
                value={datos.nombreProducto}
                onChange={(e) => setDatos({ ...datos, nombreProducto: e.target.value })}
                required
              />
            </Field>

            <div className="flex flex-col gap-1.5">
              <CampoSelect
                id="prod-marca"
                label="Marca"
                placeholder={catalogoHc ? 'Sin marca' : 'Elige la marca'}
                className="w-full min-w-0"
                value={datos.marca ?? ''}
                onChange={(marca) => setDatos({ ...datos, marca: marca || null })}
                opciones={marcas.map((m) => ({ value: m.nombre, label: m.nombre }))}
                // En Homecenter la marca es opcional: la opción vacía es «sin marca».
                incluirTodas={catalogoHc}
              />
              <p className="text-xs text-muted-foreground">
                Si no está en la lista, agrégala con el botón «Marcas».
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="prod-coltrade">Precio Coltrade base</FieldLabel>
                <Input
                  id="prod-coltrade"
                  type="number"
                  min={0}
                  max={PRECIO_MAXIMO}
                  step={1}
                  value={datos.precioVentaColtrade ?? ''}
                  onChange={(e) =>
                    setDatos({ ...datos, precioVentaColtrade: numeroONulo(e.target.value) })
                  }
                  required={!catalogoHc}
                />
                <FieldDescription>
                  {catalogoHc ? 'Opcional. ' : ''}Vale los días que no tienen un precio por periodo.
                  Los cambios de precio se registran en «Precios por periodo».
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="prod-claro">Precio de venta {fuente.nombreCanal}</FieldLabel>
                <Input
                  id="prod-claro"
                  type="number"
                  min={0}
                  max={PRECIO_MAXIMO}
                  step={1}
                  value={datos.precioVentaClaro ?? ''}
                  onChange={(e) =>
                    setDatos({ ...datos, precioVentaClaro: numeroONulo(e.target.value) })
                  }
                  required={!catalogoHc}
                />
                {catalogoHc && <FieldDescription>Opcional.</FieldDescription>}
              </Field>
            </div>

            {fuente.conPuntos && (
              <Field>
                <FieldLabel htmlFor="prod-puntaje">Puntaje</FieldLabel>
                <Input
                  id="prod-puntaje"
                  type="number"
                  step={1}
                  value={datos.puntaje ?? ''}
                  onChange={(e) =>
                    setDatos({
                      ...datos,
                      puntaje: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                />
                <FieldDescription>Opcional.</FieldDescription>
              </Field>
            )}

            {cuentaVentas && (
              <div className="flex items-center gap-3">
                <Switch
                  id="prod-cuenta-ventas"
                  checked={datos.cuentaVentas ?? true}
                  onCheckedChange={(valor) => setDatos({ ...datos, cuentaVentas: valor })}
                />
                <Label htmlFor="prod-cuenta-ventas" className="flex flex-col items-start gap-0.5">
                  Cuenta ventas
                  <span className="text-xs font-normal text-muted-foreground">
                    {producto?.delPlanBelkin
                      ? 'Es del plan Recomiéndame Belkin: sus ventas entran siempre.'
                      : 'Apagado, sus ventas nuevas no entran al importar. Lo ya cargado no cambia.'}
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
          <Button type="submit" form="producto-form" disabled={guardar.isPending}>
            {guardar.isPending && <Spinner data-icon="inline-start" />}
            {editando ? 'Guardar' : 'Crear'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
