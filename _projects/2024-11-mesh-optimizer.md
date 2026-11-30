---
title: mesh_optimizer
date: 2024-11-01
category: pipelines
tags:
  - pipelines
repo: https://github.com/michael-kato/mesh_optimizer
demo_anchor: "#mesh-optimizer-demo"
demo_label: Interactive before/after demo
stack:
  - Maya
  - Python
  - PyMEL
  - OpenMaya 2.0
summary: "A Maya tool written with PyMEL and the OpenMaya 2.0 API for cleaning up meshes. It deletes redundant edges left over from construction or booleans (skipping UV borders), softens unnecessary hard edges that duplicate vertices through split normals and tangents, and runs a greedy triangulation pass so assets hold their shape better through decimation."
---
