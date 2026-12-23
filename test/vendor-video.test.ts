import { expect, it, vi } from "vitest";
import { fileURLToPath } from "node:url";
import { directAPI, directAPIs, defaultVideoSettings } from "../src/shared/custom-models.js";
import { generateVendorVideo, testVideoConnection } from "../src/daemon/vendor-video.js";
import { discoverProviderModels } from "../src/daemon/provider-model-discovery.js";
import { SeedanceProvider } from "../src/daemon/seedance-provider.js";
import { seedanceModel } from "../src/daemon/seedance-models.js";

it("supports 30 seconds for Seedance 2.6 and MAGI-2 via Ark without forwarding credentials to storage",async()=>{
  const seed = seedanceModel("volcengine-ark","doubao-seedance-2-6-261215")!;
  expect([Math.min(...seed.durations),Math.max(...seed.durations)]).toEqual([4,30]);
  const request=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({id:"task"}))
    .mockResolvedValueOnce(Response.json({status:"succeeded",content:{video_url:"https://cdn.example/movie.mp4"}}))
    .mockResolvedValueOnce(new Response("video"));
  const provider=new SeedanceProvider("volcengine-ark",()=>"mock",request,0,1000,{baseUrl:directAPIs.SandAI,name:"Sand AI"});
  await provider.generate({...seed,id:"magi-2",resolutions:["1080p"]},{prompt:"test",duration:30,aspectRatio:"16:9"},undefined);
  expect(request.mock.calls[0]![0]).toBe(directAPIs.SandAI+"/contents/generations/tasks");
  expect(JSON.parse(String(request.mock.calls[0]![1]?.body))).toMatchObject({model:"magi-2",duration:30,resolution:"1080p"});
  expect(request.mock.calls[2]![1]?.headers).toBeUndefined();
});

it("recognizes official GPT models returned by the account",async()=>{
  const result=await discoverProviderModels({baseUrl:directAPIs.OpenAI,authentication:"api_key",apiKey:"mock",api:"openai-responses"},
    async()=>Response.json({data:[{id:"gpt-6.3"},{id:"gpt-image-2.6"}]}));
  expect(result.models[0]?.usages?.language).toBe(true);
  expect(result.models[1]?.usages?.image?.protocol).toBe("openai-images");
});

for (const frame of [false,true]) it(`HappyWan async video, first frame: ${frame}`,async()=>{
  const source={baseUrl:"https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1",apiKey:"mock"};
  expect(directAPI(source)).toBe(true);
  expect(directAPI({baseUrl:source.baseUrl.replace(".com/",".com.invalid/")})).toBe(false);
  const request=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({output:{task_id:"123"}}))
    .mockResolvedValueOnce(Response.json({output:{task_status:"SUCCEEDED",video_url:"https://cdn.example/test.mp4"}}))
    .mockResolvedValueOnce(new Response("data",{headers:{"content-type":"video/mp4"}}));
  const model={...defaultVideoSettings("happywan"),id:"happywan",provider:"custom",providerName:"wan",name:"wan",maxImageReferences:1};
  await generateVendorVideo("happywan",source,model,{prompt:"test",duration:45,references:frame?[{
    type:"image",name:"sample.png",mediaType:"image/png",absolutePath:fileURLToPath(import.meta.url),
  }]:[]},request);
  const init=request.mock.calls[0]![1]!;
  expect(new Headers(init.headers).get("X-DashScope-Async")).toBe("enable");
  const body=JSON.parse(String(init.body));
  expect(body.input.media?.[0]?.type).toBe(frame?"first_frame":undefined);
  expect(request.mock.calls[1]![0]).toBe(source.baseUrl+"/tasks/123");
  expect(request.mock.calls[2]![1]?.headers).toBeUndefined();
});

it("distinguishes direct endpoints from similarly named relays", () => {
  expect(directAPI({baseUrl: directAPIs.Kling})).toBe(true);
  expect(directAPI({baseUrl: directAPIs.Kling + ".example.net"})).toBe(false);
});

for (const protocol of ["pixverse", "kling"] as const) {
  const pix = protocol === "pixverse";
  const source = {baseUrl: pix ? directAPIs.PixVerse : directAPIs.Kling, apiKey: "mock"};
  it(`${protocol} submits the first frame at maximum duration without retrying failed generation`, async () => {
    const request=vi.fn<typeof fetch>();
    if (pix) request.mockResolvedValueOnce(Response.json({ErrCode:0,Resp:{img_id:123}}));
    request.mockResolvedValueOnce(new Response(null,{status:403}));
    const config=defaultVideoSettings(protocol);
    const model={...config,id:pix?"v7":"kling-4.5-preview",provider:"custom",providerName:protocol,name:protocol,maxImageReferences:1};
    const duration=pix?60:45;
    await expect(generateVendorVideo(protocol,source,model,{prompt:"test",duration,references:[{
      type:"image",name:"test.png",mediaType:"image/png",absolutePath:fileURLToPath(import.meta.url),
    }]},request)).rejects.toThrow("403");
    expect(request).toHaveBeenCalledTimes(pix?2:1);
    const [url,opts]=request.mock.calls.at(-1)!;
    expect(url).toBe(source.baseUrl+(pix?"/video/img/generate":"/image-to-video/kling-4.5-preview"));
    const payload=JSON.parse(String(opts?.body));
    if(pix) expect(payload).toMatchObject({duration,img_id:123});
    else {
      expect(payload.settings.duration).toBe(duration);
      expect(payload.contents[1].type).toBe("first_frame");
    }
  });
  it(`${protocol} submits once, polls and downloads without credentials`, async () => {
    const url = "https://cdn.example/video.mp4";
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(pix ? {ErrCode: 0, Resp: {video_id: 12}} : {code: 0, data: {id: "12"}}))
      .mockResolvedValueOnce(Response.json(pix ? {ErrCode: 0, Resp: {status: 1, url}} : {code: 0, data: [{id:"12", status:"succeeded", outputs:[{url}]}]}))
      .mockResolvedValueOnce(new Response("video", {headers: {"Content-Type":"video/mp4"}}));
    const model = { ...defaultVideoSettings(protocol), id: pix ? "v7" : "kling-4.5-preview", provider: "custom", providerName: protocol, name: protocol, maxImageReferences: 0 };
    const result = await generateVendorVideo(protocol, source, model, {prompt:"test"}, request);
    expect(result.requestId).toBe("12");
    expect(request.mock.calls[0]?.[0]).toBe(source.baseUrl + (pix ? "/video/text/generate" : "/text-to-video/kling-4.5-preview"));
    expect(request.mock.calls[2]?.[1]?.headers).toBeUndefined();
    expect(request.mock.calls.filter(([,opts]) => opts?.method === "POST")).toHaveLength(1);
  });
  it(`${protocol} rejects HTTP 200 with a failed credential check`, async () => {
    await expect(testVideoConnection(protocol, source, vi.fn<typeof fetch>().mockResolvedValue(Response.json({code: 42, ErrCode: 42})))).rejects.toThrow("42");
  });
}
