import { useEffect, useMemo } from "react";
import "./styles/TechStackNew.css";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { defaultConfig, TechStackItem } from "../config";
import { usePortfolio } from "../context/PortfolioContext";

gsap.registerPlugin(ScrollTrigger);

function buildPyramidRows(items: TechStackItem[]): TechStackItem[][] {
  if (items.length === 0) return [];
  const baseCapacities = [12, 10, 8, 6, 4, 2];
  const totalBase = baseCapacities.reduce((sum, cap) => sum + cap, 0);

  const capacities = [...baseCapacities];
  let extra = items.length - totalBase;
  let nextTopCap = 14;
  while (extra > 0) {
    capacities.unshift(nextTopCap);
    extra -= nextTopCap;
    nextTopCap += 2;
  }

  const rows: TechStackItem[][] = [];
  let cursor = 0;
  for (const cap of capacities) {
    if (cursor >= items.length) break;
    rows.push(items.slice(cursor, cursor + cap));
    cursor += cap;
  }
  return rows;
}

const TechStackNew = () => {
  const { portfolio } = usePortfolio();
  const techItems = useMemo(
    () => portfolio.techStack ?? defaultConfig.techStack ?? [],
    [portfolio.techStack]
  );
  const techRows = useMemo(() => buildPyramidRows(techItems), [techItems]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      // 1. Heading slide-up
      gsap.fromTo(
        ".techstack-content h2",
        { opacity: 0, y: 50 },
        {
          opacity: 1,
          y: 0,
          duration: 0.8,
          ease: "power3.out",
          scrollTrigger: {
            trigger: ".techstack-content",
            start: "top 80%",
            toggleActions: "play none none none",
          },
        }
      );

      // 2. Pyramid rows slide-up with smooth stagger
      gsap.fromTo(
        ".techstack-row",
        { opacity: 0, y: 35 },
        {
          opacity: 1,
          y: 0,
          duration: 0.55,
          stagger: 0.1,
          ease: "power3.out",
          scrollTrigger: {
            trigger: ".techstack-pyramid",
            start: "top 85%",
            toggleActions: "play none none none",
          },
        }
      );
    });

    return () => ctx.revert();
  }, [techRows]);

  return (
    <div className="techstack-new">
      {/* Video Background */}
      <div className="techstack-video-container">
        <video
          autoPlay
          loop
          muted
          playsInline
          className="techstack-video"
        >
          <source src="/video/video.webm" type="video/webm" />
        </video>
        {/* Dark Overlay */}
        <div className="techstack-overlay"></div>
      </div>

      {/* Content */}
      <div className="techstack-content">
        <h2>Tech Stack</h2>

        <div className="techstack-pyramid">
          {techRows.map((row, rowIndex) => (
            <div key={rowIndex} className="techstack-row">
              {row.map((tech, techIndex) => (
                <a
                  key={`${tech.name}-${techIndex}`}
                  href={tech.url || "#"}
                  target={tech.url ? "_blank" : undefined}
                  rel={tech.url ? "noopener noreferrer" : undefined}
                  className="techstack-item"
                  title={tech.name}
                  data-cursor="disable"
                >
                  <img src={tech.icon} alt={tech.name} loading="lazy" decoding="async" />
                  <span>{tech.name}</span>
                </a>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default TechStackNew;
