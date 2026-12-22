import type { TradeCategory } from '../types';

export interface SampleInspectionCase {
  id: string;
  label: string;
  mode: 'preventivo' | 'diagnostica';
  categoria: TradeCategory;
  clienteNome: string;
  clienteIndirizzo: string;
  descrizione: string;
  ricaricoPercentuale: number;
  imageUrl: string;
}

export const SAMPLE_CASES: SampleInspectionCase[] = [
  {
    id: 'sample-plumbing',
    label: 'Perdita Sifone Bagno',
    mode: 'diagnostica',
    categoria: 'Idraulica',
    clienteNome: 'Marco Ferretti',
    clienteIndirizzo: 'Via Torino 28, Milano',
    descrizione:
      'Gocciolamento continuo dal raccordo in ottone sotto il lavabo del bagno principale. Il sifone presenta ossidazione verde e le guarnizioni risultano secche. Umidità visibile lungo le piastrelle adiacenti.',
    ricaricoPercentuale: 20,
    imageUrl: '/src/assets/images/sample_plumbing_leak_1797457497096.jpg',
  },
  {
    id: 'sample-electrical',
    label: 'Quadro Elettrico Bruciato',
    mode: 'diagnostica',
    categoria: 'Elettricità',
    clienteNome: 'Officina Bellini Snc',
    clienteIndirizzo: 'Via Emilia 114, Bologna',
    descrizione:
      'Odore di bruciato dal quadro elettrico in garage e distacco frequente della linea prese. Morsettiera superiore annerita con cavi da sostituire e necessità di messa a norma con magnetotermici differenziali.',
    ricaricoPercentuale: 15,
    imageUrl: '/src/assets/images/sample_electrical_panel_1797457497494.jpg',
  },
  {
    id: 'sample-masonry',
    label: 'Crepa e Umidità Parete',
    mode: 'preventivo',
    categoria: 'Muratura',
    clienteNome: 'Condominio San Marco',
    clienteIndirizzo: 'Corso Vittorio 64, Torino',
    descrizione:
      'Sopralluogo per ripristino parete interna di circa 6 mq con intonaco scrostato, efflorescenze saline alla base e lesione diagonale sull’intonaco. Necessaria rimozione parte ammalorata, rete porta-intonaco, rasatura deumidificante e tinteggiatura.',
    ricaricoPercentuale: 15,
    imageUrl: '/src/assets/images/sample_masonry_crack_1797457495346.jpg',
  },
];
