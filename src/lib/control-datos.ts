// Dónde se guarda el Control: en la colección «ajustes» de Firestore, que firestore.rules ya cierra a todos menos a los administradores.
// - ajustes/control: precio del filamento y de la luz, y el peso y las horas de cada pieza (privados: no van en «productos», que es pública).
// - ajustes/encargo-…: un documento por encargo, con clase = "encargo".
import { collection, deleteDoc, doc, onSnapshot, query, setDoc, where, writeBatch, deleteField } from 'firebase/firestore';
import { db } from './firebase';
import type { Ajustes, DatosPieza, Encargo, Tarifa } from './control';

export type Almacen = {
  escuchar: (cb: (es: Encargo[]) => void, fallo: (e: unknown) => void) => () => void;
  escucharAjustes: (cb: (a: Partial<Ajustes>) => void, fallo: (e: unknown) => void) => () => void;
  nuevoId: () => string;
  guardar: (id: string, datos: Partial<Encargo>) => Promise<void>;
  borrar: (id: string) => Promise<void>;
  guardarPiezas: (piezas: Record<string, DatosPieza | null>) => Promise<void>;
  guardarTarifa: (t: Tarifa) => Promise<void>;
  importar: (es: Omit<Encargo, 'id'>[]) => Promise<void>;
};

const col = () => collection(db(), 'ajustes');
const nuevoId = () => `encargo-${doc(col()).id}`;
const sinId = ({ id: _, ...e }: Partial<Encargo>) => e;

export const almacenFirestore: Almacen = {
  escuchar: (cb, fallo) => onSnapshot(query(col(), where('clase', '==', 'encargo')), (s) => cb(s.docs.map((d) => ({ ...(d.data() as Encargo), id: d.id }))), fallo),
  escucharAjustes: (cb, fallo) => onSnapshot(doc(col(), 'control'), (d) => cb((d.data() ?? {}) as Partial<Ajustes>), fallo),
  nuevoId,
  guardar: (id, datos) => setDoc(doc(col(), id), { ...sinId(datos), clase: 'encargo' }, { merge: true }),
  borrar: (id) => deleteDoc(doc(col(), id)),
  guardarPiezas: (piezas) => setDoc(doc(col(), 'control'), { piezas: Object.fromEntries(Object.entries(piezas).map(([k, v]) => [k, v ?? deleteField()])) }, { merge: true }),
  guardarTarifa: (tarifa) => setDoc(doc(col(), 'control'), { tarifa }, { merge: true }),
  importar: async (es) => {
    for (let i = 0; i < es.length; i += 400) {
      const lote = writeBatch(db());
      es.slice(i, i + 400).forEach((e) => lote.set(doc(col(), nuevoId()), { ...e, clase: 'encargo' }));
      await lote.commit();
    }
  },
};
