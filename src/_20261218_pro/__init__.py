from flask import Flask, render_template, url_for

app = Flask(__name__)

# 依照此處的順序展示，檔案放在 static/images/。
PHOTOS = (
    ("braies.webp", "布萊埃斯湖", "Lago di Braies", "山峰與森林圍繞的布萊埃斯湖，湖畔有一座碼頭"),
    ("seceda.webp", "塞切達山脊", "Seceda", "起伏的草坡延伸至塞切達鋸齒狀的山脊"),
    ("tre-cime.webp", "拉瓦雷多三峰", "Tre Cime di Lavaredo", "陽光照在拉瓦雷多三峰的岩壁上"),
    ("alpe-di-siusi.webp", "休斯高原", "Alpe di Siusi", "休斯高原的山間小屋與日出"),
)


@app.get("/")
def index() -> str:
    photos = [
        {
            "url": url_for("static", filename=f"images/{filename}"),
            "title": title,
            "location": location,
            "alt": alt,
        }
        for filename, title, location, alt in PHOTOS
    ]
    return render_template("index.html", photos=photos)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def main() -> None:
    app.run(host="127.0.0.1", port=5000)
