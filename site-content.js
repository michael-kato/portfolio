/**
 * Portfolio Data - Centralized content for Michael Kato's portfolio site
 * This file contains all project and art data to make maintenance easier
 */


window.projectData = {
  "project-code-fixes": {
    title: "Code Contributions",
    description: `
<div class="project-section">
  <p>I contributed to the Horizon Worlds Unity C# codebase through performance fixes and code instrumentation.</p>

  <p>Highlights include:</p>
  <ul class="project-list">
    <li>Identified and patched dozens of wasteful memory allocations throughout the codebase, reducing expensive garbage collection events and memory fragmentation which often led to OOM crashes.</li>
    <li>Submitted performance fixes for avatars, particle systems, navigation portals, collision, and game script, batching/caching Unity native calls, and eliminating other wasteful work. Swept nearly the entire codebase to batch apply performance fixes in hundreds of C# files.</li>
    <li>Regularly resolved ship-blocking performance regressions. Went full cycle from profiling, to using a suite of internal tools to narrow down likely code culprits, to reverting/disabling/rate limiting offending changes, or reaching out to responsible parties to do the same.</li>
    </ul>
</div>
  `,
    images: null,
    video: null
  },
  "project-perf-framework": {
    title: "Automation Framework",
    description: `
<div class="project-section">
  <p>I collaborated with lead engineers to design and instrument a comprehensive performance monitoring system for Horizon Worlds' weekly release cadence, starting as a solo initiative before growing into a dedicated team effort.</p>

  <p>The framework:</p>
  <ul class="project-list">
    <li>Instrumented the majority of our game code with a custom C# profiling system I helped develop, running in all builds including live production</li>
    <li>Tracked systems like physics, scripting, animation, rendering, VFX, audio, and even garbage collection</li>
    <li>Ran on pre-submission, continuous integration, and on-demand for developer testing, and in live user builds. It was quite versatile.</li>
    <li>Detected regressions within hours of a code change landing and generated downloadable profiler artifacts for debugging</li>
  </ul>
</div>
  `,
    images: null,
    video: null
  },

  "project-perf-dashboards": {
    title: "Visualization Dashboards",
    description: `
<div class="project-section">
  <p>Horizon Worlds collected a massive amount of data from multiple sources: automation, developer testing, and live users. When I first started at Meta much of this data was not being surfaced anywhere, so in order to make this information accessible to all team members, I created lots of dashboards showing performance trends using SQL.</p>
  
  <p>These dashboards:</p>
  <ul class="project-list">
    <li>Allowed users to aggregate performance characteristics including by world, player count, hardware SKU, game version, time of day, etc. I created separate dashboards showing automation results, generic perf queries, more specialized "hitch" (aka CPU bubble) trackers, and more.</li>
    <li>Automated the detection of regressions and emailed alerts to relevant stakeholders</li>
    <li>Enabled data-driven prioritization of optimizations and helped teams prove the impact of performance work</li>
  </ul>
  <p>Because these tools were internal to Meta, the mockups below are a rough approximation of what they looked like.</p>
</div>
  `,
    images: [
      "/resources/hitch_dashboard.PNG",
      "/resources/fps_dashboard.PNG"
    ],
    video: null
  },
  "project-outsourcing-pipeline": {
    title: "Outsourcing Pipeline",
    description: `
<div class="project-section">
  <p>To support a high-volume outsourcing operation, I built an end-to-end automated pipeline handling both the delivery of tools packages to vendors and the ingestion of completed assets back into our perforce depot.</p>

  <p>The pipeline handled:</p>
  <ul class="project-list">
    <li>Delivery: automatically packaged all Python dependencies in-place, bundled metadata file references, zipped the environment, pushed to AWS, and sent a confirmation email to vendors, and debugged issues</li>
    <li>Ingestion: pulled completed vendor assets into the Perforce depot, ran the QA validation suite automatically, and notified artists of new assets ready for manual review</li>
    <li>Eliminated manual handoff steps on both ends of the outsourcing loop, reducing the risk of broken environments or missed QA failures reaching the training pipeline</li>
  </ul>
</div>
  `,
    images: null,
    video: null
  },
  "project-asset-qa": {
    title: "Asset Validation QA Tools",
    description: `
<div class="project-section">
  <p>At Apple, we processed thousands of 3D models from internal teams and external vendors. Quality issues frequently caused pipeline failures, wasting resources during training data generation and artist time. Together with the TA team, we developed validation tools that helped smooth things out.</p>
  
  <p>These QA tools:</p>
  <ul class="project-list">
    <li>Checked for a host of common asset importation errors such as abnormal size, missing textures, improper material settings, etc.</li>
    <li>Generated thumbnail images automatically for use in the asset browser</li>
    <li>Standardized quality and saved artists time</li>
  </ul>
</div>
  `,
    images: null,
    video: null
  },

  "project-proc-scene": {
    title: "Procedural Scene Generation",
    description: `
<div class="project-section">
  <p>Apple Vision Pro required massive amounts of photoreal images to train its visual recognition. Working with a lead TA, I developed a procedural generation system that created semi-randomized sets of interior layouts to help generate new data overnight without the need for additional artists.</p>
  
  <p>The system:</p>
  <ul class="project-list">
    <li>Procedurally modified the floorplan of existing interior scenes and dynamically extruded new walls, windows, and crevices</li>
    <li>Randomly repositioned furniture and props to create new arrangements</li>
    <li>Automatically submitted to Perforce, Deadline for rendering, and an email announcement to key stakeholders</li>
  </ul>
</div>
  `,
    images: null,
    video: null
  },
  "project-perf-ownership": {
    title: "Performance Ownership",
    description: `
<div class="project-section">
  <p>For Call of Duty: WWII, I was the primary performance stakeholder responsible for maintaining 60fps across the entire singleplayer campaign, zombies mode, hub world, and several multiplayer maps.</p>

  <p>This role included:</p>
  <ul class="project-list">
    <li>Weekly performance reviews with art and design leads across environment, lighting, VFX, and design disciplines</li>
    <li>Deep enough familiarity with every team's toolchain to diagnose performance issues and either directly resolve them, or propose specific fixes to stakeholders if large changes were required.
    Common fixes included adding occluders to block rendering visibility, reducing physics impacts in VFX, reducing count/size of dynamic lights, adding LODs, culling bones on characters, tweaking rendering features in game script, etc.</li>
    <li>Identified a cross-studio team that had fallen behind on performance optimization for their assigned level, escalated to production, and coordinated resources to close the gap before it became a shipping risk</li>
  </ul>
</div>
  `,
    images: null,
    video: null
  },
  "project-lod-pipeline": {
    title: "LOD Generation Pipeline",
    description: `
<div class="project-section">
  <p>For Call of Duty: WWII, I partnered with the central technology group to integrate a proprietary LOD generation algorithm into Sledgehammer's asset pipeline, replacing hand-authored LODs for every 3D asset in the game.</p>

  <p>The system:</p>
  <ul class="project-list">
    <li>Applied to every environment prop, vehicle, character, and weapon in the game with geometry-type presets tuned for hard surface, organic, and foliage meshes</li>
    <li>Was effective enough that I was able to add and tune LODs for the majority of a full Call of Duty title essentially on my own</li>
    <li>Enabled more consistent and aggressive LOD budgets than manual artist work, directly supporting the 60fps target across console generations</li>
    <li>Extended into a secondary Maya tool that atlased textures for ultra-cheap final LODs, combining the LOD algorithm, custom skinning tools, and Python automation into a single pipeline</li>
  </ul>
</div>
  `,
    images: null,
    video: null
  },

  "project-edge-cleanup": {
    title: "Edge Cleanup Tool",
    description: `
<div class="project-section">
  <p>I developed a Maya tool that analyzes mesh topology to identify redundant edges for deletion and unneccessary hard edges that could be made soft, which helps with vertex counts. Niether of these operations drastically affects the final look of the model and both of them can save significant amounts of geo complexity in certain cases.</p>
  
  <p>This optimization tool:</p>
  <ul class="project-list">
    <li>Uses adjustable thresholds to determine which edges to delete or soften</li>
    <li>Is aware of UV seams and will not delete edges that would break UVs.</li>
    <li>Uses a greedy triangulation algorithm, which can help objects retain their shape better during decimation</li>
    <li>Became a standard part of our asset export process. The normal softening feature in particular saved us a full millisecond in some environments.</li>
  </ul>
</div>
  `,
    images: [
      "/resources/delete_edges_01.png",
      "/resources/delete_edges_02.png",
      "/resources/delete_edges_03.png",
      "/resources/delete_edges_04.png",
      "/resources/smooth_edges_01.png",
      "/resources/smooth_edges_02.png",
      "/resources/smooth_edges_03.png",
      "/resources/triangulation.png"
      
    ],
    video: null
  }
};
