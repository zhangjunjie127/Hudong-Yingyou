import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MinimizeIcon } from "@solar-icons/react/linear";
import { createPortal } from "react-dom";
import type { ImageModel, VideoModel, RunToolRequest } from "../shared/contracts.js";
import type { PlayableStoryTree } from "../shared/playable-story-tree.js";
import { apiUrl, assignPlayableStoryTreeVideos, cancelToolJob, listImageModelCatalog, listToolJobs, listVideoModelCatalog, startToolJob, uploadLibraryAsset } from "./api.js";
import { storyResources, resourceImageInput, sceneSeconds, splitStoryShots, linkedShotId, updateResource, type Resource } from "./story-production.js";
import { Maximize, X } from "./icons.js";

type Board = {
  videoResolutions?: Record<string,string>;
  resources: Resource[];
  times: Record<string,number>;
  refs: Record<string,string[]>;
  scripts: Record<string,string>;
  clips: Record<string,string>;
  jobs: Record<string,string>;
  finished: Record<string,string>;
};
type Props = {projectId:string; tree:PlayableStoryTree; revision:string; onApplied:()=>void; blocked?:string; beforeSync?:()=>Promise<void>};
const url = (id:string) => apiUrl(`/library/assets/${encodeURIComponent(id)}/content`);
const modelKey = (m?: {provider:string;id:string}) => m ? JSON.stringify([m.provider,m.id]) : "";
const ref = (m:ImageModel | VideoModel) => ({provider:m.provider,id:m.id});

export function StoryProductionBoard(props:Props) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="settings-primary-button" onClick={()=>setOpen(true)}>核心资源 · 打开制作画布</button>
    {open && createPortal(<BoardView {...props} onClose={()=>setOpen(false)} />,document.body)}
  </>;
}

const kinds=["角色","场景","道具","造型"];
function Versions({row,edit,close}:{row:Resource;edit:(patch:Partial<Resource>)=>void;close:()=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [preview,setPreview]=useState<string>();
  useEffect(()=>{modal.current?.showModal();},[]);
  return <dialog ref={modal} className="production-board production-versions" aria-label="历史版本"
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(preview)setPreview(undefined);else close();}}>
    <header><strong>{row.name} · 历史版本（{row.history?.length}）</strong>
      {preview && <button onClick={()=>setPreview(undefined)}>返回列表</button>}
      <button aria-label="关闭历史版本" onClick={close}><X size={16}/></button>
    </header>
    {preview ? <img src={url(preview)} alt={row.name}/> :
      <div className="production-version-grid">{row.history?.map((id,i)=><section key={id}>
        <button aria-label={`放大历史图片 ${i+1}`} onClick={()=>setPreview(id)}><img loading="lazy" src={url(id)} alt={row.name}/></button>
        <button disabled={row.locked} title={row.locked?"请先解锁资产":"恢复为当前图片"} onClick={()=>{edit({asset:id,locked:false});close();}}>恢复</button>
        <button onClick={()=>{
          if (!confirm("删除这条历史记录？素材库原图不受影响。")) return;
          const history=row.history!.filter(item=>item!==id);
          edit({history});
          if (!history.length) close();
        }}>删除</button>
      </section>)}</div>}
  </dialog>;
}

function BoardView({projectId,tree,revision,onApplied,onClose,blocked,beforeSync}:Props & {onClose:()=>void}) {
  const key = `puteng:production:1:${projectId}:${tree.overview!.sourceFingerprint}`;
  const [board,setBoard] = useState<Board>(() => {
    const saved = localStorage.getItem(key);
    if (saved) return JSON.parse(saved);
    return {resources:storyResources(tree),times:{},refs:{},scripts:{},clips:{},jobs:{},finished:{}};
  });
  const [review,setReview] = useState<Resource[] | null>(board.resources);
  const dialog = useRef<HTMLDialogElement>(null);
  const [images,setImages] = useState<ImageModel[]>([]);
  const [videos,setVideos] = useState<VideoModel[]>([]);
  const [imageKey,setImage] = useState("");
  const [videoKey,setVideo] = useState("");
  const [stage,setStage] = useState<"images"|"shots">("images");
  const [expanded,setExpanded] = useState<string>();
  const [category,setCategory]=useState("角色");
  const [historyKey,setHistoryKey]=useState<string>();
  const historyRow=board.resources.find(r=>r.key===historyKey);
  const active=category==="全部" || board.resources.some(r=>r.kind===category)
    ? category : board.resources[0]?.kind ?? "全部";
  const visible=expanded ? board.resources.filter(r=>r.key===expanded) :
    kinds.flatMap(kind=>active==="全部" || active===kind ? board.resources.filter(r=>r.kind===kind) : []);
  const items = useRef<HTMLFieldSetElement>(null);
  const gridScroll = useRef(0);
  useLayoutEffect(()=>{
    if (items.current) items.current.scrollTop = expanded ? 0 : gridScroll.current;
  },[expanded]);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [generating,setGenerating] = useState<string>();
  const [failed,setFailed] = useState<Set<string>>(new Set());
  const controller = useRef<AbortController | null>(null);
  const sections = tree.chapters.flatMap(c=>c.episodes.flatMap(e=>e.sections)).filter(s=>!s.sourceRemoved);
  const image = images.find(m=>modelKey(m)===imageKey);
  const video = videos.find(m=>modelKey(m)===videoKey);
  const resolution = video?.resolutions.find(r=>r===board.videoResolutions?.[videoKey]) ?? video?.resolutions[0];
  const ready = board.resources.length > 0 && board.resources.every(r=>r.locked && r.asset);
  const synced = !blocked && sections.every(s=>s.canvasNodeId && !s.sourcePending);
  useEffect(()=>{
    dialog.current?.showModal();
    if (review !== null) return;
    const fail = (e:Error)=>setMessage(e.message);
    void listImageModelCatalog().then(c=>{
      setImages(c.models);
      setImage(modelKey(c.models.find(m=>modelKey(m)===modelKey(c.defaultModel)) ?? c.models[0]));
    }).catch(fail);
    void listVideoModelCatalog().then(c=>{
      const available = c.models.filter(m=>m.maxImageReferences>0 && m.durations.length);
      setVideos(available);
      setVideo(modelKey(available.find(m=>modelKey(m)===modelKey(c.defaultModel)) ?? available[0]));
    }).catch(fail);
    return ()=>controller.current?.abort();
  },[review === null]);

  const current = useRef(board);
  function save(next:Board) {
    localStorage.setItem(key, JSON.stringify(next));
    current.current = next;
    setBoard(next);
  }
  function put(field: "scripts"|"jobs"|"clips"|"finished",id:string,value:string) {
    const b=current.current;
    save({...b,[field]:{...b[field],[id]:value}});
  }
  function edit(row:Resource, patch:Partial<Resource>) {
    if ("asset" in patch && failed.has(row.key)) setFailed(prev=>{
      const next=new Set(prev);
      next.delete(row.key);
      return next;
    });
    const b=current.current;
    save({...b,resources:b.resources.map(r=>r.key===row.key ? updateResource(r,patch):r)});
  }
  async function run(work:(signal:AbortSignal)=>Promise<string>) {
    if (controller.current) return;
    const ctl = new AbortController();
    controller.current=ctl;
    setBusy(true);
    try { setMessage(await work(ctl.signal)); }
    catch(e) { setMessage(ctl.signal.aborted ? "已停止，已完成的素材保留" : String(e)); }
    finally { controller.current=null; setBusy(false); }
  }
  async function job(id:string,type:"generate-image"|"generate-video",input:RunToolRequest,title:string,signal:AbortSignal) {
    signal.throwIfAborted();
    let jobId=current.current.jobs[id];
    if (!jobId) {
      jobId=(await startToolJob(type,input,title)).id;
      put("jobs",id,jobId);
    }
    for (;;) {
      if (signal.aborted) {
        await cancelToolJob(jobId).catch(()=>{});
        signal.throwIfAborted();
      }
      const result=(await listToolJobs()).find(j=>j.id===jobId);
      if (!result || result.status !== "running") {
        put("jobs",id,"");
        const asset=result?.run?.files[0]?.assetId;
        if (!asset || result?.status!=="succeeded") throw new Error(result?.error || "任务未完成，请先核对素材库，再决定是否重试");
        return asset;
      }
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  }
  function generate(row:Resource) {
    if (!image || !confirm(`使用 ${image.name} 生成 1 张资产图，可能产生费用。继续？`)) return;
    void run(async signal=>{
      setMessage(`生图 · ${row.name}`);
      setGenerating(row.key);
      try {
        const asset=await job(row.key,"generate-image",{imageModel:ref(image),...resourceImageInput(row,image.generationOptions)},row.name,signal);
        signal.throwIfAborted();
        edit(row,{asset,locked:false});
        return "图片已生成，请审核并锁定";
      } catch (error) {
        if (!signal.aborted) setFailed(prev=>new Set(prev).add(row.key));
        throw error;
      } finally {
        setGenerating(undefined);
      }
    });
  }
  const plans=sections.map(s=>{
    const seconds=board.times[s.id] ?? sceneSeconds(s);
    const script=s.scriptText.trim() || s.beats.filter(b=>b.kind==="plot").map(b=>b.text).join("\n") || s.objective || s.title;
    const refs=board.refs[s.id] ?? board.resources.filter(r=>r.name.split(" / ").every(n=>(s.title+script).includes(n))).map(r=>r.key);
    const selected=board.resources.filter(r=>refs.includes(r.key));
    let previous:string|undefined;
    const shots=splitStoryShots(seconds,video?.durations ?? [],script).map((shot,i)=>{
      const k=JSON.stringify([s.id,seconds,videoKey,i]);
      const prompt=board.scripts[k] ?? shot.prompt;
      // Existing clips were always generated at the model's first resolution.
      const base=JSON.stringify([k,imageKey,shot.duration,selected.map(r=>r.asset),prompt,
        ...(resolution===video?.resolutions[0] ? [] : [resolution])]);
      const id=linkedShotId(board.clips,base,previous,i);
      previous=board.clips[id];
      return {...shot,k,base,id,prompt};
    });
    return {s,seconds,selected,refs,shots};
  });
  function produce(batch:typeof plans, single?:number) {
    if (!video || !resolution || !image?.supportsReferenceImage || !ready || !synced) return;
    const invalid=batch.find(p=>!p.selected.length || !p.shots.length || p.shots.some(sh=>!sh.prompt.trim()));
    if (invalid) {setMessage(`请为「${invalid.s.title}」确认参考资产、节点时长和镜头内容`);return;}
    const count=batch.reduce((n,p)=>n+p.shots.filter((sh,i)=>single===undefined ? !board.clips[sh.id] : i===single).length,0);
    if (count && !confirm(`预计最多生成 ${count} 张首帧（${image.name}）和 ${count} 段视频（${video.name} · ${resolution}），将消耗模型额度。继续？`)) return;
    void run(async signal=>{
      await beforeSync?.();
      const {referenceSheet,joinShots}=await import("./story-production-media.js");
      let applied=0, skipped=0;
      try {
        for (const {s,shots,selected} of batch) {
          const resolved = shots.map(sh=>({...sh}));
          for (const [i,shot] of resolved.entries()) {
            const previous=i ? current.current.clips[resolved[i-1]!.id] : undefined;
            shot.id=linkedShotId(current.current.clips,shot.base,previous,i);
            if (single!==undefined ? single!==i : !!current.current.clips[shot.id]) continue;
            if (!shot.id) throw new Error("请先生成上一镜头");
            const title=`${s.title} · 镜头 ${i+1}/${shots.length}`;
            setMessage(`${title} · 制作首帧`);
            const option=image.generationOptions.find(o=>o.aspectRatio===video.aspectRatios[0]) ?? image.generationOptions[0];
            if (!option) throw new Error("该生图模型未提供参考图参数");
            const desc=`${s.title}，${selected.map(r=>r.name).join("、")}。${shot.prompt}`;
            const frameId=`frame:${shot.id}:${previous ?? ""}`;
            let frame=current.current.clips[frameId];
            if (!frame) {
              const sheet=await referenceSheet(selected.map(r=>r.asset!),previous);
              frame=await job(frameId,"generate-image",{imageModel:ref(image),resolution:option.resolution,aspectRatio:option.aspectRatio,images:[sheet],
                prompt:`生成单幅电影镜头首帧，禁止拼贴、文字。严格依照参考图中的面孔、服装、道具和环境。${previous?"最后一格是上一镜尾帧，衔接动作、光线和视线方向。":""}${desc}`},title,signal);
              put("clips",frameId,frame);
            }
            setMessage(`${title} · 生成视频`);
            const mode=video.referenceModes?.includes("frame") ? "frame" : video.imageReferenceMode ?? "reference";
            const clip=await job(shot.id,"generate-video",{model:ref(video),duration:shot.duration,referenceMode:mode,
              references:[{assetId:frame,type:"image"}],aspectRatio:(mode==="frame"?video.frameAspectRatios:video.imageAspectRatios)?.[0] ?? video.aspectRatios[0],
              resolution,prompt:`保持参考图人物、服装和环境一致，按顺序表演，禁止字幕及界面。第 ${shot.start} 至 ${shot.start+shot.seconds} 秒：${desc}`},title,signal);
            put("clips",shot.id,clip);
          }
          if (resolved.some(sh=>!current.current.clips[sh.id])) continue;
          setMessage(`${s.title} · 合成并匹配节点`);
          const parts=resolved.map(sh=>({id:current.current.clips[sh.id]!,seconds:sh.seconds,duration:sh.duration}));
          const signature=JSON.stringify([s.id,parts]);
          const asset=current.current.finished[signature] || await joinShots(parts,`ep${s.episodeNumber}-${s.sceneNumber}`,signal);
          put("finished",signature,asset);
          signal.throwIfAborted();
          const result=await assignPlayableStoryTreeVideos(projectId,revision,{[s.id]:asset});
          applied+=result.addedVideos;
          skipped+=result.skippedVideoAssignments;
        }
      } finally { if (applied) onApplied(); }
      if (single!==undefined && !applied && !skipped) return "镜头已生成，请继续生成后续镜头，完成后自动合成。";
      return `完成 · 新匹配 ${applied} 个节点，保留已有内容 ${skipped} 个。成片已存入素材库。`;
    });
  }
  const canMake=!!video && !!resolution && ready && synced && !!image?.supportsReferenceImage;
  if (review) return <dialog key="review" ref={dialog} className="production-board production-review" aria-label="资产统计"
    onCancel={onClose} onKeyDown={e=>e.stopPropagation()}>
    <header><strong>资产统计</strong><span aria-live="polite">共 {review.length} 项</span></header>
    <div className="production-review-list">
      {kinds.map(kind=>{
        const rows=review.filter(row=>row.kind===kind);
        const label=kind==="造型"?"角色造型":kind;
        return <section key={kind}>
          <strong>{label} · {rows.length}</strong>
          {rows.map(row=><div key={row.key}>
            <span>{row.name}</span>
            {row.locked ? <small>已锁定</small> :
              <button type="button" title="删除" aria-label={`删除${label}：${row.name}`}
                onClick={()=>setReview(review.filter(r=>r.key!==row.key))}><X size={15}/></button>}
          </div>)}
        </section>;
      })}
    </div>
    {message && <div role="alert">{message}</div>}
    <footer>
      <button type="button" onClick={onClose}>取消</button>
      <button type="button" disabled={!review.length && !!board.resources.length} onClick={()=>{
        if (review.length!==board.resources.length) {
          const keys=new Set(review.map(r=>r.key));
          const refs=Object.fromEntries(Object.entries(board.refs).map(([id,values])=>[id,values.filter(k=>keys.has(k))]));
          try { save({...board,resources:review,refs}); }
          catch { setMessage("资产清单保存失败，请检查浏览器存储空间。"); return; }
        }
        setMessage("");
        setReview(null);
      }}>确认进入画布</button>
    </footer>
  </dialog>;
  return <dialog ref={dialog} className="production-board" onCancel={e=>{e.preventDefault();if(expanded)setExpanded(undefined);else if(!busy)onClose();}} onKeyDown={e=>e.stopPropagation()}>
    <header><strong>剧本制作画布</strong>
      <button type="button" aria-pressed={stage==="images"} disabled={busy} onClick={()=>setStage("images")}>1 · 资产审核 {board.resources.filter(r=>r.locked).length}/{board.resources.length}</button>
      <button type="button" aria-pressed={stage==="shots"} disabled={!ready || busy} onClick={()=>{setExpanded(undefined);setStage("shots");}}>2 · 分镜与视频</button>
      <button type="button" disabled={busy} aria-label="关闭" onClick={onClose}><X size={16}/></button>
    </header>
    <fieldset disabled={busy}><div className="production-tools">
      <select aria-label="生图模型" value={imageKey} onChange={e=>setImage(e.target.value)}>
        {!images.length && <option>暂无生图模型</option>}
        {images.map(m=><option key={modelKey(m)} value={modelKey(m)}>{m.providerName} · {m.name}</option>)}
      </select>
      {stage==="shots" && <>
        <select aria-label="视频模型" value={videoKey} onChange={e=>setVideo(e.target.value)}>
          {!videos.length && <option>暂无图生视频模型</option>}
          {videos.map(m=><option key={modelKey(m)} value={modelKey(m)}>{m.name} · 最长 {Math.max(...m.durations)} 秒</option>)}
        </select>
        <span>分辨率</span>
        <select aria-label="分辨率" value={resolution ?? ""} disabled={!resolution}
          onChange={e=>save({...board,videoResolutions:{...board.videoResolutions,[videoKey]:e.target.value}})}>
          {!resolution && <option value="">暂无可用分辨率</option>}
          {video?.resolutions.map(r=><option key={r} value={r}>{r}</option>)}
        </select>
        <button disabled={!canMake} onClick={()=>produce(plans)}>生成全剧并匹配</button>
        {!synced && <span>{blocked || "请先同步全部剧情节点并确认剧本修改"}</span>}
        {!image?.supportsReferenceImage && <span>请选择支持参考图的生图模型</span>}
      </>}
    </div></fieldset>
    <div role="status">{message}{busy && <button onClick={()=>controller.current?.abort()}>停止</button>}
      {!busy && (!images.length || !videos.length) && <span> 未配置可用的{!images.length?"生图":"图生视频"}模型。<a href="#/settings/providers" target="_blank" rel="noreferrer">打开服务商设置</a></span>}
    </div>
    {stage==="images" && !expanded && <nav className="production-tools" aria-label="资产分类">
      {["全部",...kinds].map(kind=>{
        const count=kind==="全部"?board.resources.length:board.resources.filter(r=>r.kind===kind).length;
        return <button key={kind} disabled={!count || busy} aria-pressed={active===kind} onClick={()=>{
          setCategory(kind);
          if(items.current) items.current.scrollTop=0;
        }}>{kind==="造型"?"角色造型":kind}（{count}）</button>;
      })}
    </nav>}
    {historyRow && <Versions row={historyRow} edit={patch=>edit(historyRow,patch)} close={()=>setHistoryKey(undefined)}/>}
    <fieldset ref={items} className={`production-items${expanded?" is-expanded":""}`} disabled={busy}>
      {stage==="images" ? visible.map(row=><article key={row.key}>
        <div className="production-asset-title">
          <strong>{row.kind} · {row.name}</strong>
          <button type="button" title={expanded?"还原":"最大化"} aria-label={`${expanded?"还原":"最大化"} ${row.name}`} onClick={()=>{
            if (!expanded) gridScroll.current=items.current?.scrollTop ?? 0;
            setExpanded(expanded ? undefined : row.key);
          }}>{expanded?<MinimizeIcon size={17}/>:<Maximize size={17}/>}</button>
        </div>
        {generating===row.key ? <div className="production-empty" role="status">生成中…</div> :
          row.asset ? <a href={url(row.asset)} target="_blank" rel="noreferrer"><img src={url(row.asset)} alt={row.name}/></a> :
          <div className="production-empty" role="status">{failed.has(row.key)?"生成失败":"待生成"}</div>}
        <textarea aria-label={`${row.name}提示词`} disabled={row.locked} value={row.prompt} onChange={e=>edit(row,{prompt:e.target.value,asset:undefined})}/>
        <div><button disabled={row.locked || !image} onClick={()=>generate(row)}>{generating===row.key?"生成中…":row.asset || failed.has(row.key)?"重新生成":"生成"}</button>
          {row.asset && failed.has(row.key) && generating!==row.key && <span role="status">生成失败，已保留原图</span>}
          <label>替换<input hidden disabled={row.locked} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
            const f=e.target.files?.[0];e.target.value="";
            if (f && ["image/png","image/jpeg","image/webp"].includes(f.type)) void run(async()=>{const a=await uploadLibraryAsset(f,f.type as "image/png"|"image/jpeg"|"image/webp");edit(row,{asset:a.id,locked:false});return "已替换，请重新审核";});
          }}/></label>
          <button disabled={!row.asset} aria-pressed={!!row.locked} onClick={()=>edit(row,{locked:!row.locked})}>{row.locked?"已锁定":"确认锁定"}</button>
          <button disabled={!row.history?.length} onClick={()=>setHistoryKey(row.key)}>历史版本（{row.history?.length ?? 0}）</button>
          <button disabled={row.locked} onClick={()=>{save({...board,resources:board.resources.filter(r=>r.key!==row.key)});setExpanded(undefined);}}>移除</button>
        </div>
      </article>) : plans.map(p=><article className="production-scene" key={p.s.id}>
        <strong>第 {p.s.episodeNumber} 集 · {p.s.title}</strong>
        <div>时长（秒）<input type="number" min={1} max={7200} value={p.seconds} onChange={e=>save({...board,times:{...board.times,[p.s.id]:Number(e.target.value)}})}/>
          <button disabled={!canMake} onClick={()=>produce([p])}>生成节点并匹配</button></div>
        <div>{board.resources.map(r=><button key={r.key} aria-pressed={p.refs.includes(r.key)} onClick={()=>save({...board,refs:{...board.refs,[p.s.id]:p.refs.includes(r.key)?p.refs.filter(k=>k!==r.key):[...p.refs,r.key]}})}>{r.name}</button>)}</div>
        {p.shots.map((shot,i)=><div key={shot.k}>
          <span>镜头 {i+1} · {shot.start}–{shot.start+shot.seconds} 秒</span>
          <textarea aria-label={`镜头${i+1}`} value={shot.prompt} onChange={e=>put("scripts",shot.k,e.target.value)}/>
          {board.clips[shot.id] && <video preload="none" controls src={url(board.clips[shot.id]!)}/>}
          <button disabled={!canMake || !shot.id} onClick={()=>produce([p],i)}>{board.clips[shot.id]?"重做镜头":"生成镜头"}</button>
        </div>)}
      </article>)}
    </fieldset>
  </dialog>;
}
