"""Render the fresh paired evaluation, after analyze.py and venue_panel.py."""
from collections import Counter
from pathlib import Path
import json
import math

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D

here = Path(__file__).resolve().parent
report = json.loads((here / "statistics.json").read_text())
panel = json.loads((here / "venue-results.json").read_text())
new = report["replication"]
ink, teal, fill, guide = "#173743", "#007D75", "#BCDAD1", "#819296"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.edgecolor": guide, "axes.labelcolor": ink, "xtick.color": ink, "ytick.color": ink,
                     "xtick.major.size": 0, "ytick.major.size": 0, "text.color": ink})
fig, axs = plt.subplots(1, 2, figsize=(11.2, 6))
fig.subplots_adjust(left=.083, right=.973, bottom=.255, top=.76, wspace=.31)
fig.text(.065, .925, "How closely did the simulator match Google?", fontsize=22, weight="bold")
fig.text(.066, .86, f"Meatpacking District, New York  ·  {new['requested_prompts']} new searches  ·  Three runs per search on each side", fontsize=11)
for ax in axs:
    ax.set_facecolor("#FAFCFC")
    ax.grid(True, color="#DFE8E7", linewidth=.65, zorder=0)
    ax.set_axisbelow(True)
    ax.set_xlabel("Simulator mention rate (%)", labelpad=7)
    ax.set_ylabel("Google AI Mode mention rate (%)", labelpad=7)


def axes(ax, limit, ticks, model, points):
    ax.set(xlim=(-limit*.065,limit*1.06), ylim=(-limit*.065,limit*1.06), xticks=ticks, yticks=ticks)
    ax.plot([0,limit], [0,limit], linestyle=(0,(3,3)), color=guide, linewidth=1.4, zorder=1)
    if model:
        start, end = min(points), max(points)
        ax.plot([start,end], [100*model["intercept"]+model["slope"]*x for x in (start,end)],
                color=ink, linewidth=1.8, zorder=2)


rows = [r for r in report["by_prompt"] if r["real_n"] and r["simulated_n"]]
pairs = Counter((100*r["simulated"]/r["simulated_n"], 100*r["real"]/r["real_n"]) for r in rows)
ax = axs[0]
ax.set_title("Pastis across search questions", loc="left", fontsize=13, weight="bold", pad=15)
axes(ax, 100, [0, 25, 50, 75, 100], new["fit"], [x for x,_ in pairs])
for (x,y), count in pairs.items():
    ax.scatter(x,y,s=140+count*19,facecolor=fill,edgecolor=teal,linewidth=1,zorder=3,clip_on=False)
    ax.text(x,y,str(count),color=ink,ha="center",va="center",fontsize=8,weight="bold",zorder=4)
ax = axs[1]
ax.set_title("Eleven venues across the same searches", loc="left", fontsize=13, weight="bold", pad=15)
venues = panel["venues"]
m = max(10,math.ceil(max(max(r["google_rate"],r["simulator_rate"])*100 for r in venues)/10)*10)
ticks = list(range(0,m+1,5 if m<=25 else 10))
axes(ax,m,ticks,panel["fit"],[100*r["simulator_rate"] for r in venues])
for r in venues:
    target = r["business_id"] == "pastis"
    x,y = 100*r["simulator_rate"], 100*r["google_rate"]
    ax.scatter(x,y,s=84 if target else 45,marker="D" if target else "o",edgecolor=teal,
               facecolor=teal if target else fill,linewidth=1,zorder=4,clip_on=False)
    if target:
        is_right = x > .73 * m
        ax.annotate("Pastis",(x,y),xytext=(-9 if is_right else 9,6),textcoords="offset points",ha="right" if is_right else "left",
                    fontsize=9,weight="bold",color=teal,zorder=5)
fig.legend(handles=[Line2D([],[],color=guide,linestyle=(0,(3,3)),label="Perfect agreement"),
                    Line2D([],[],color=ink,linewidth=1.8,label="Best fit on this batch")],
           loc="center",bbox_to_anchor=(.5,.137),ncol=2,frameon=False)
fig.text(.065,.061,"Left: numbers count questions at each pair of rates.   Right: each marker represents one venue selected before the test.",fontsize=9)
fig.savefig(here / "calibration.png",dpi=170,facecolor="white")
