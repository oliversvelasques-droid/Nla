// Dados do jogo: itens, diálogos e noites (tudo fictício)
export const ITENS=[
 {id:'guarana',nome:'Guaraná Faísca 600ml',preco:4.5,desc:'Refrigerante de guaraná com gás demais. A lata brilha no escuro (um pouco).',prop:'Soda_05001',cor:'#e8a21a'},
 {id:'salgadinho',nome:'Salgadinho Crocantão Queijo',preco:3.0,desc:'Deixa o dedo laranja por três dias. O saco vem sempre pela metade de ar.',prop:'potato_chips_01',cor:'#f0b030'},
 {id:'pao',nome:'Pão de Forma Lua Cheia',preco:6.0,desc:'Fatias quadradas, miolo macio. Dizem que dura mais que o prazo diz.',prop:'bread_02',cor:'#d9b27a'},
 {id:'leite',nome:'Leite Vaquinha Feliz 1L',preco:5.5,desc:'Caixinha com uma vaca sorrindo. Sorrindo demais.',prop:'Milk_03',cor:'#e8e8f0'},
 {id:'fita',nome:'Fita VHS Gravatudo 120min',preco:9.9,desc:'Fita virgem. Algumas voltam do cliente com coisas gravadas.',prop:'Video_player',cor:'#303040'},
 {id:'pilha',nome:'Pilhas Duralux (par)',preco:4.0,desc:'Duram o suficiente para a lanterna aguentar a noite. Quase sempre.',prop:'Canned_food',cor:'#c0392b'},
 {id:'cafe',nome:'Café Madrugada 250g',preco:12.0,desc:'Forte, amargo e vendido em maior quantidade depois das 3h.',prop:'Canned_food_05',cor:'#5a3a20'},
 {id:'sal',nome:'Sal Estrela do Sul 1kg',preco:2.5,desc:'Item mais importante da loja. Não deixe acabar. Não pergunte por quê.',prop:'Flour_01',cor:'#f4f4f4'},
 {id:'picole',nome:'Picolé Tchibum Uva',preco:3.5,desc:'Congelado no freezer dos fundos. A cor da língua não sai.',prop:'Frozen_01',cor:'#7a3fb0'},
 {id:'cartao',nome:'Cartão de Orelhão 20 créditos',preco:8.0,desc:'Para ligar de telefone público. O orelhão da esquina toca sozinho às vezes.',prop:'Magazine',cor:'#2a8f6a'}
];
// diálogos curtos (exibidos na caixa de texto durante o atendimento)
export const FALAS={
 normal:[
  {q:'Boa noite. Só isso, e rápido, tenho que chegar em Marília até o amanhecer.',tipo:'caminhoneiro'},
  {q:'Moço, esse café tá velho? Vou dirigir a noite toda. Pode botar mais um pão aí também.',tipo:'viajante'},
  {q:'Você é novo aqui, né? O outro rapaz sumiu... ah, desculpa. Eu falo demais. Pode cobrar.',tipo:'cliente'}
 ],
 anomalia:[
  {q:'Eu. Quero. O mesmo. De ontem. Não existe ontem aqui. Me dá o de ontem.',tipo:'visitante'},
  {q:'Estou pagando com o seu nome. Fica com ele de troco. Ele é seu mesmo?',tipo:'visitante'}
 ]
};
// cada noite: marcos de tempo (minutos desde 00:00) -> evento
export const NOITES=[
 {n:1,nome:'Noite 1',meta:'Aprenda o ritmo. O estoque de sal não pode acabar.',visitantes:.0,
  eventos:[{t:5,tipo:'msg',txt:'Contrato assinado. 5 noites. Boa sorte, novato.'},{t:60,tipo:'bilhete'},{t:180,tipo:'disjuntor'},{t:300,tipo:'msg',txt:'O silêncio de antes do amanhecer...'}]},
 {n:2,nome:'Noite 2',meta:'Alguns clientes não são o que parecem.',visitantes:.25,eventos:[{t:90,tipo:'cracha'}]},
 {n:3,nome:'Noite 3',meta:'Algo derruba as prateleiras no escuro.',visitantes:.35,eventos:[{t:150,tipo:'sabotagem'}]},
 {n:4,nome:'Noite 4',meta:'Às 4h o dono liga. Não abra a porta às 5h.',visitantes:.4,eventos:[{t:240,tipo:'ligacao'}]},
 {n:5,nome:'Noite 5',meta:'A revelação.',visitantes:.5,eventos:[{t:270,tipo:'perseguicao'}]}
];
