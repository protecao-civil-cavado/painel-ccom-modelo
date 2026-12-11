#!/usr/bin/env python3
"""Gera o pacote de um município para o painel CCOM e para a app Resiliente.
Uso: python3 gerar_municipio.py "Amares" [--costa] [--barragem Caniçada] [--saida pasta]
Fontes: geoapi.pt (CAOP: limites do concelho e das freguesias, contactos gerais do município),
Nominatim/OpenStreetMap (localização da sede), Open-Meteo (altitude das freguesias, pelo modelo de terreno da previsão)."""
import json,sys,urllib.request,urllib.parse,os,unicodedata,argparse,re
from shapely.geometry import shape,mapping
UA={'User-Agent':'painel-ccom-modelo (protecao civil)'}
def get(u):
    with urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=90) as r:return json.load(r)
def slug(t):return re.sub(r'[^a-z0-9]+','-',unicodedata.normalize('NFD',t).encode('ascii','ignore').decode().lower()).strip('-')
def rnd(g,n=5):
    if isinstance(g,(list,tuple)):
        if g and isinstance(g[0],(int,float)):return [round(g[0],n),round(g[1],n)]
        return [rnd(x,n) for x in g]
    return g
def simpl(geom,tol=0.0002):
    s=shape(geom).simplify(tol,preserve_topology=True);m=mapping(s)
    return {'type':m['type'],'coordinates':rnd(json.loads(json.dumps(m['coordinates'])))}
def main():
    a=argparse.ArgumentParser();a.add_argument('nome');a.add_argument('--costa',action='store_true');a.add_argument('--barragem',default='')
    a.add_argument('--de',default='de');a.add_argument('--saida',default='.');a.add_argument('--app',default='',help='pasta onde gerar também o pacote da app Resiliente');o=a.parse_args()
    q=urllib.parse.quote(o.nome)
    M=get(f'https://json.geoapi.pt/municipio/{q}');F=get(f'https://json.geoapi.pt/municipio/{q}/freguesias')
    mun=simpl(M['geojson']['geometry'])
    fr=[[f['properties']['freguesia'],simpl(f['geometry'])] for f in F['geojsons']['freguesias']]
    fr.sort(key=lambda x:x[0])
    # sede do concelho
    try:
        r=get('https://nominatim.openstreetmap.org/search?'+urllib.parse.urlencode({'q':f"{o.nome}, {M.get('distrito','')}, Portugal",'format':'json','limit':5}))
        cand=[x for x in r if x.get('addresstype') in ('town','city','village','municipality')] or r
        sede=[round(float(cand[0]['lat']),4),round(float(cand[0]['lon']),4)]
    except Exception:
        c=M['geojson']['properties']['centros']['centroide'];sede=[round(c[1],4),round(c[0],4)]
    # freguesia mais alta (centróide)
    cs=[shape(g).representative_point() for _,g in fr]
    try:
        # altitude pelo modelo digital de terreno do Open-Meteo (vem com a previsão de cada ponto)
        P=cs+[type('p',(),{'y':sede[0],'x':sede[1]})()]
        r=get('https://api.open-meteo.com/v1/forecast?current=temperature_2m&latitude='+','.join(f'{p.y:.4f}' for p in P)+'&longitude='+','.join(f'{p.x:.4f}' for p in P))
        r=r if isinstance(r,list) else [r];el=[x['elevation'] for x in r[:-1]];es=r[-1]['elevation']
    except Exception: el=[0]*len(cs);es=0
    pontos={f'{o.nome} (sede)':sede}
    i=max(range(len(el)),key=lambda k:el[k])
    if el[i]-es>=120:
        nm=re.sub(r'^Uni[aã]o das freguesias de\s+','UF ',fr[i][0],flags=re.I)
        pontos[f'{nm} ({int(el[i])} m)']=[round(cs[i].y,4),round(cs[i].x,4)]
    tel=str(M.get('telefone') or '');tel=(tel[:3]+' '+tel[3:6]+' '+tel[6:]) if len(tel)==9 else tel
    rod=' · '.join(x for x in [f"Município {o.de} {o.nome}",M.get('morada',''),M.get('codigopostal',''),('Tel. '+tel) if tel else '',M.get('email','')] if x)
    cfg={'nome':o.nome,'de':o.de,'sigla':'SMPC','servico':'Serviço Municipal de Proteção Civil','dico':M['codigoine'],
         'ipmaArea':{'Braga':'BRG','Viana do Castelo':'VCT','Porto':'PTO','Vila Real':'VRL'}.get(M.get('distrito',''),''),
         'costa':o.costa,'centro':sede,'pontos':pontos,'servidor':'','ccomTel':'','rodape':rod,
         'assinatura':f"{'Serviço Municipal de Proteção Civil'}\nCâmara Municipal {o.de} {o.nome}",'logo':'',
         'app':{'nome':f'{o.nome} Resiliente','repo':'','ficheiro':'avisos.json'},'barragens':{'ultima':o.barragem},
         'gelo':[],'modulos':{'ocorrencias':False,'equipas':False,'barragens':bool(o.barragem),'pmepc':False,'relatorioSemanal':False}}
    d=os.path.join(o.saida,slug(o.nome));os.makedirs(os.path.join(d,'municipio'),exist_ok=True)
    js='/* Configuração do painel CCOM para o município '+o.de+' '+o.nome+'.\n   Gerado por ferramentas/gerar_municipio.py; reveja e complete (servidor, contactos, logótipo, módulos). Ver GUIA.md. */\nwindow.MUNICIPIO='+json.dumps(cfg,ensure_ascii=False,indent=2)+';\n'
    open(os.path.join(d,'config.js'),'w').write(js)
    dados={'freg':{'m':mun,'f':fr},'apri':None,'hist':{},'sgif':{}}
    open(os.path.join(d,'municipio','dados.js'),'w').write('/* Limites do concelho e das freguesias (CAOP, via geoapi.pt), simplificados a ~20 m.\n   Opcional: apri (ARPSI da APA), hist (histórico de inundações por freguesia), sgif (incêndios rurais por freguesia). */\nwindow.MUNICIPIO_DADOS='+json.dumps(dados,ensure_ascii=False,separators=(',',':'))+';\n')
    man={'name':f'CCOM {o.nome} · Apoio à Decisão','short_name':f'CCOM {o.nome}','start_url':'./','scope':'./','display':'standalone','background_color':'#070b12','theme_color':'#0c1424',
         'icons':[{'src':'icon-192.png','sizes':'192x192','type':'image/png'},{'src':'icon-512.png','sizes':'512x512','type':'image/png'},{'src':'icon-maskable-512.png','sizes':'512x512','type':'image/png','purpose':'maskable'}]}
    open(os.path.join(d,'manifest.webmanifest'),'w').write(json.dumps(man,ensure_ascii=False,indent=2))
    if o.app:
        da=os.path.join(o.app,slug(o.nome));os.makedirs(da,exist_ok=True)
        ac={'municipio':o.nome,'de':o.de,'nome':f'{o.nome} Resiliente','areaIpma':cfg['ipmaArea'],'ipmaLocal':1030300,'ipmaLocalNome':'Braga',
            'dico':M['codigoine'],'lat':sede[0],'lon':sede[1],'telMunicipal':'','local':{'bombeiros':'','psp':'','gnr':'','smpc':''},
            'hospital':{'nome':'','desc':'','tel':''},'csrepcTel':['253 600 560','253 201 350'],
            'smpc':{'tel':tel,'email':M.get('email',''),'desc':f"Prevenção, planeamento e informação. {M.get('morada','')}, {M.get('codigopostal','')}. Não é linha de emergência."},
            'cruzVermelha':{'tel':'','desc':''},'policiaMunicipal':None,'sobrantes':None,'riscos':{},'riscosExcluir':[],'logos':'','cor':'#0b5cab'}
        open(os.path.join(da,'config.js'),'w').write('/* Configuração da app '+ac['nome']+'. Gerado por ferramentas/gerar_municipio.py.\n   ATENÇÃO: o telefone e o email do SMPC vieram dos contactos gerais do município (geoapi.pt); substitua pelos do SMPC.\n   Preencha o hospital, o número municipal, a Cruz Vermelha, os riscos do concelho (riscos) e o logótipo. Ver GUIA.md. */\nwindow.APP='+json.dumps(ac,ensure_ascii=False,indent=2)+';\n')
        am={'name':f'{o.nome} Resiliente – Proteção Civil','short_name':f'{o.nome} Resiliente','description':'Prepare a sua família para uma emergência: mochila de 72 h, plano familiar, avisos e o que fazer.',
            'start_url':'./index.html','scope':'./','display':'standalone','orientation':'portrait','background_color':'#0b5cab','theme_color':'#0b5cab','lang':'pt-PT',
            'icons':[{'src':'icon-192.png','sizes':'192x192','type':'image/png'},{'src':'icon-512.png','sizes':'512x512','type':'image/png'},{'src':'icon-maskable-512.png','sizes':'512x512','type':'image/png','purpose':'maskable'}]}
        open(os.path.join(da,'manifest.webmanifest'),'w').write(json.dumps(am,ensure_ascii=False,indent=2))
        nomes=[re.sub(r'^Uni[aã]o das freguesias de\s+','UF ',n,flags=re.I) for n,_ in fr]
        open(os.path.join(da,'ulpc.json'),'w').write(json.dumps({'unidades':[{'freguesia':n,'contacto':'','email':''} for n in nomes]},ensure_ascii=False,indent=1))
        open(os.path.join(da,'bombeiros.json'),'w').write(json.dumps({'corporacoes':[],'freguesias':{}},ensure_ascii=False,indent=1))
        open(os.path.join(da,'avisos.json'),'w').write(json.dumps({'atualizado':'','avisos':[]},indent=2))
    print(d,len(fr),'freguesias',pontos)
if __name__=='__main__':main()
