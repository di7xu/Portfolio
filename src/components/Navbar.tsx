import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import HoverLinks from "./HoverLinks";
import { gsap } from "gsap";
import Lenis from "lenis";
import "./styles/Navbar.css";
import { usePortfolio } from "../context/PortfolioContext";
import { smoothNavigateTo } from "../utils/navigation";

gsap.registerPlugin(ScrollTrigger);
export let lenis: Lenis | null = null;

const Navbar = () => {
  const { portfolio } = usePortfolio();
  const [dkMenuOpen, setDkMenuOpen] = useState(false);
  const dkWrapRef = useRef<HTMLDivElement | null>(null);
  const dkBtnRef = useRef<HTMLButtonElement | null>(null);
  const dkMenuId = useId();

  const initials = portfolio.developer.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "DK";

  useEffect(() => {
    if (!dkMenuOpen) return;

    const handleOutsidePointer = (e: PointerEvent) => {
      if (dkWrapRef.current && !dkWrapRef.current.contains(e.target as Node)) {
        setDkMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDkMenuOpen(false);
        dkBtnRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handleOutsidePointer);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dkMenuOpen]);

  useEffect(() => {
    // On mobile and tablet devices, use native root browser touch scrolling
    if (window.innerWidth <= 1024) {
      document.documentElement.style.overflowX = "clip";
      document.documentElement.style.overflowY = "auto";
      document.body.style.overflowX = "clip";
      document.body.style.overflowY = "visible";

      const links = document.querySelectorAll(".header ul a[data-href]");
      const clickHandlers: Array<[Element, (e: Event) => void]> = [];
      links.forEach((elem) => {
        const handler = (e: Event) => {
          const targetHref = (elem as HTMLElement).getAttribute("data-href");
          if (targetHref) {
            e.preventDefault();
            smoothNavigateTo(targetHref);
          }
        };
        elem.addEventListener("click", handler);
        clickHandlers.push([elem, handler]);
      });

      return () => {
        clickHandlers.forEach(([elem, handler]) => elem.removeEventListener("click", handler));
      };
    }

    // Initialize Lenis smooth scroll for Desktop
    lenis = new Lenis({
      duration: 1.7,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: "vertical",
      gestureOrientation: "vertical",
      smoothWheel: true,
      wheelMultiplier: 1.7,
      touchMultiplier: 2,
      infinite: false,
    });

    // Start paused until loader completes
    lenis.stop();

    let reqId: number;
    function raf(time: number) {
      lenis?.raf(time);
      reqId = requestAnimationFrame(raf);
    }
    reqId = requestAnimationFrame(raf);

    // Handle navigation links on desktop
    const links = document.querySelectorAll(".header ul a[data-href]");
    links.forEach((elem) => {
      const element = elem as HTMLAnchorElement;
      element.addEventListener("click", (e) => {
        e.preventDefault();
        const section = element.getAttribute("data-href");
        if (section) {
          smoothNavigateTo(section);
        }
      });
    });

    const resizeHandler = () => {
      lenis?.resize();
    };
    window.addEventListener("resize", resizeHandler);

    return () => {
      cancelAnimationFrame(reqId);
      window.removeEventListener("resize", resizeHandler);
      lenis?.destroy();
      lenis = null;
    };
  }, []);
  return (
    <>
      <div className="header">
        <div className="navbar-brand-wrap" ref={dkWrapRef}>
          <button
            ref={dkBtnRef}
            type="button"
            className="navbar-title navbar-brand-trigger"
            aria-expanded={dkMenuOpen}
            aria-controls={dkMenuId}
            aria-haspopup="true"
            data-cursor="disable"
            onClick={() => setDkMenuOpen((prev) => !prev)}
          >
            <span>{initials}</span>
            <span className={`navbar-brand-caret ${dkMenuOpen ? "open" : ""}`} aria-hidden="true">
              ▾
            </span>
          </button>

          {dkMenuOpen && (
            <div id={dkMenuId} className="navbar-brand-dropdown" data-cursor="disable">
              <button
                type="button"
                className="navbar-dropdown-item"
                onClick={() => {
                  setDkMenuOpen(false);
                  smoothNavigateTo("#landingDiv");
                }}
              >
                <span>Home</span>
                <span className="navbar-dropdown-sub">Top of page</span>
              </button>
              <Link
                to="/myworks"
                className="navbar-dropdown-item"
                onClick={() => setDkMenuOpen(false)}
              >
                <span>All Works</span>
                <span className="navbar-dropdown-sub">View all projects</span>
              </Link>
              <Link
                to="/admin"
                className="navbar-dropdown-item navbar-dropdown-manage"
                onClick={() => setDkMenuOpen(false)}
              >
                <span>Manage Portfolio</span>
                <span className="navbar-dropdown-sub">2-Step Auth Panel</span>
              </Link>
            </div>
          )}
        </div>
        <a
          href={`mailto:${portfolio.contact.email}`}
          className="navbar-connect"
          data-cursor="disable"
        >
          {portfolio.contact.email}
        </a>
        <ul>
          <li>
            <a data-href="#about" href="#about">
              <HoverLinks text="ABOUT" />
            </a>
          </li>
          <li>
            <a data-href="#work" href="#work">
              <HoverLinks text="WORK" />
            </a>
          </li>
          <li>
            <a data-href="#contact" href="#contact">
              <HoverLinks text="CONTACT" />
            </a>
          </li>
        </ul>
      </div>

      <div className="landing-circle1"></div>
      <div className="landing-circle2"></div>
      <div className="nav-fade"></div>
    </>
  );
};

export default Navbar;
