import { it,expect } from "vitest";
import { defaultVideoSettings, normalizeModelUsages } from "../src/shared/custom-models.js";
import { splitStoryShots, sceneSeconds, storyResources, linkedShotId, resourceImageInput } from "../src/renderer/story-production.js";
import type { PlayableStoryTree, PlayableStoryTreeSection } from "../src/shared/playable-story-tree.js";

it("reads clock durations instead of estimating from character count",()=>{
  for (const title of ["时长：01:45","节点时长 00：01：45","duration: 1:45"]) {
    expect(sceneSeconds({title,scriptText:""} as PlayableStoryTreeSection)).toBe(105);
  }
});

it("invalidates downstream footage after rebuilding a preceding shot",()=>{
  const clips={"frame:b:old":"frame",b:"clip"};
  expect(linkedShotId(clips,"b","old",1)).toBe("b");
  expect(linkedShotId(clips,"b",undefined,1)).toBe("");
  const next=linkedShotId(clips,"b","new",1);
  expect(next).not.toBe("b");
  expect(linkedShotId({...clips,[next]:"newClip"},"b","new",1)).toBe(next);
});

it("uses the selected model limits without capping the node duration",()=>{
  const seconds=sceneSeconds({title:"时长：1分50秒",scriptText:""} as PlayableStoryTreeSection);
  expect(seconds).toBe(110);
  for (const protocol of ["pixverse","kling"] as const) {
    const video=normalizeModelUsages({video:defaultVideoSettings(protocol)})!.video!;
    expect(splitStoryShots(seconds,video.durations,"一。二。三。").map(s=>s.duration)).toEqual(protocol==="pixverse"?[60,50]:[45,45,20]);
    for (const length of [1,3,44,45,46,60,61,62,125]) {
      const shots=splitStoryShots(length,video.durations,"对白");
      expect(shots.reduce((sum,s)=>sum+s.seconds,0)).toBe(length);
      expect(shots.every(s=>video.durations.includes(s.duration) && s.seconds<=s.duration)).toBe(true);
    }
  }
});
it("trims fixed-length output and avoids cutting below the provider minimum",()=>{
  expect(splitStoryShots(13,[5,10],"场景").map(s=>s.seconds)).toEqual([10,3]);
  expect(splitStoryShots(61,defaultVideoSettings("pixverse").durations,"场景").map(s=>s.duration)).toEqual([58,3]);
  expect(splitStoryShots(110,[45,20],"只说一次。").filter(s=>s.prompt.includes("只说一次"))).toHaveLength(1);
});
it("deduplicates resources while respecting explicit exclusions and different costumes",()=>{
  const tree={overview:{world:"现代",characters:[{name:"甲"}],scenes:["车站"],props:["钥匙","旧表"],coreElements:{characters:["甲"],scenes:[],props:[],characterLooks:[{characterName:"甲",outfit:"外套"}]}},
    removedCoreElements:{characters:[],scenes:[],props:["旧表"],characterLooks:[]}} as unknown as PlayableStoryTree;
  expect(storyResources(tree).map(r=>r.name)).toEqual(["甲","车站","钥匙","甲 / 外套"]);
});
it("applies landscape turnaround rules to saved characters only",()=>{
  const row={key:"a",kind:"角色",name:"林夏",prompt:"【未分章 / 车站】蓝外套。统一写实电影质感，单一画面，无文字和水印。"};
  const options=["9:16","4:3","16:9"].map(aspectRatio=>({aspectRatio,resolution:"1K"}));
  const input=resourceImageInput(row,options);
  expect(input.aspectRatio).toBe("16:9");
  expect(input.prompt).toMatch(/蓝外套.*左侧.*半身像.*右侧.*正面、侧面、背面/s);
  expect(input.prompt).not.toMatch(/未分章|单一画面/);
  for(const kind of ["场景","道具"]) expect(resourceImageInput({...row,kind},options)).toEqual({...options[0],prompt:row.prompt});
});
