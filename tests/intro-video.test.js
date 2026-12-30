const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");

const publicDir = path.join(__dirname, "../public");
const home = fs.readFileSync(path.join(publicDir, "index.html"), "utf8");

describe("the homepage's \"What is PlugLytics?\" video", () => {
  test("the hero links to the video section, which has the video, its poster and chapters", () => {
    expect(home).toContain('href="#what-is-pluglytics" data-play-intro');
    expect(home).toContain('id="what-is-pluglytics"');
    expect(home).toContain('poster="./media/what-is-pluglytics-poster.jpg"');
    expect(home).toContain('src="./intro-video.js');
    expect(home.match(/data-chapter="\d+"/g)).toHaveLength(6);
  });

  test("the video is tried first from the site's root, which Vercel serves from its CDN, then from /public", () => {
    const sources = [...home.matchAll(/<source src="([^"]+)" type="video\/mp4">/g)].map((match) => match[1]);
    expect(sources).toEqual(["/media/what-is-pluglytics.mp4", "./media/what-is-pluglytics.mp4"]);
  });

  test("the video and poster files exist and are served", async () => {
    for (const file of ["what-is-pluglytics.mp4", "what-is-pluglytics-poster.jpg"]) {
      expect(fs.existsSync(path.join(publicDir, "media", file))).toBe(true);
    }
    const video = await request(app).get("/public/media/what-is-pluglytics.mp4").set("Range", "bytes=0-99");
    expect(video.status).toBe(206);
    expect(video.headers["content-type"]).toBe("video/mp4");
  });
});
