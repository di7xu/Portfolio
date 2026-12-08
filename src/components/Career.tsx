import { useEffect } from "react";
import "./styles/Career.css";
import { usePortfolio } from "../context/PortfolioContext";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const getDisplayYear = (period: string) => {
  if (period.includes("Present")) return "NOW";
  if (period.includes(" - ")) {
    return period.split(" - ")[0]; // Show start year for ranges
  }
  return period; // Single year like "2021"
};

const Career = () => {
  const { portfolio } = usePortfolio();

  useEffect(() => {
    const ctx = gsap.context(() => {
      // 1. Heading slide-up
      gsap.fromTo(
        ".career-section h2",
        { opacity: 0, y: 50 },
        {
          opacity: 1,
          y: 0,
          duration: 0.8,
          ease: "power3.out",
          scrollTrigger: {
            trigger: ".career-section",
            start: "top 80%",
            toggleActions: "play none none none",
          },
        }
      );

      // 2. Timeline vertical expansion on scroll
      gsap.to(".career-timeline", {
        maxHeight: "100%",
        ease: "none",
        scrollTrigger: {
          trigger: ".career-info",
          start: "top 75%",
          end: "bottom 80%",
          scrub: 0.5,
        },
      });

      // 3. Individual career/experience boxes slide-up when entering view
      const boxes = gsap.utils.toArray<HTMLElement>(".career-info-box");
      boxes.forEach((box) => {
        gsap.fromTo(
          box,
          { opacity: 0, y: 45 },
          {
            opacity: 1,
            y: 0,
            duration: 0.65,
            ease: "power3.out",
            scrollTrigger: {
              trigger: box,
              start: "top 85%",
              toggleActions: "play none none none",
            },
          }
        );
      });
    });

    return () => ctx.revert();
  }, [portfolio.experiences]);

  return (
    <div className="career-section section-container">
      <div className="career-container">
        <h2>
          My career <span>&</span>
          <br /> experience
        </h2>
        <div className="career-info">
          <div className="career-timeline">
            <div className="career-dot"></div>
          </div>
          {portfolio.experiences.map((exp, index) => (
            <div key={index} className="career-info-box">
              <div className="career-info-in">
                <div className="career-role">
                  <h3>{exp.position}</h3>
                  <h4>{exp.company}</h4>
                </div>
                <div className="career-year">{getDisplayYear(exp.period)}</div>
              </div>
              <p>{exp.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default Career;
