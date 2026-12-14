// Browser bundle of the graph stack: graphology, sigma (WebGL), ForceAtlas2 (sync and web-worker).
import Graph from "graphology";
import Sigma from "sigma";
import forceAtlas2 from "graphology-layout-forceatlas2";
import FA2Layout from "graphology-layout-forceatlas2/worker";
window.GraphStack = { Graph, Sigma, forceAtlas2, FA2Layout };
